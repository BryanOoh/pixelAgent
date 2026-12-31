#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { formatHandoffPrBody } from '@pixelagent/shared';
import { resolve } from 'node:path';
import { applyHandoff } from './apply-handoff.js';
import { applyVisualDiff, getDesignTokens, resolveElement } from './tools.js';

const PROJECT_ROOT = resolve(process.env.PIXELAGENT_PROJECT_ROOT ?? process.cwd());

const ApplyPayloadSchema = z.object({
  schemaVersion: z.number().optional(),
  elementSelector: z.string(),
  sourceFile: z.string().nullable(),
  lineNumber: z.number().nullable(),
  madeAt: z.string().optional(),
  targetScope: z.enum(['this-instance', 'all-instances']),
  state: z.enum(['normal', 'hover', 'focus', 'active', 'disabled']),
  media: z.string().optional(),
  container: z.string().optional(),
  stylingSystem: z.enum(['tailwind', 'css-modules', 'global-css', 'inline', 'jsx-props']),
  changes: z.array(
    z.object({
      property: z.string(),
      oldValue: z.string(),
      newValue: z.string(),
    })
  ),
});

const SourceLocationSchema = z.object({
  sourceFile: z.string().nullable(),
  lineNumber: z.number().nullable(),
});

const HandoffSchema = z.object({
  edits: z.array(ApplyPayloadSchema.extend({ tagName: z.string() })),
  reorders: z
    .array(
      SourceLocationSchema.extend({
        parentSelector: z.string(),
        tagName: z.string(),
        sharedSource: z.boolean(),
        items: z.array(
          SourceLocationSchema.extend({
            index: z.number().int(),
            newIndex: z.number().int(),
            label: z.string(),
          })
        ),
      })
    )
    .optional(),
});

const HandoffPrBodySchema = z.object({
  handoff: HandoffSchema.extend({
    url: z.string(),
    viewport: z.object({ width: z.number(), height: z.number() }),
    commit: z.string().optional(),
    annotations: z.array(z.object({ selector: z.string(), note: z.string() }).passthrough()),
    reorders: z
      .array(
        z.object({
          parentSelector: z.string(),
          tagName: z.string(),
          sourceFile: z.string().nullable(),
          lineNumber: z.number().nullable(),
          sharedSource: z.boolean(),
          items: z.array(
            z.object({
              index: z.number(),
              newIndex: z.number(),
              label: z.string(),
              sourceFile: z.string().nullable(),
              lineNumber: z.number().nullable(),
            })
          ),
        })
      )
      .optional(),
  }).passthrough(),
  results: z.array(
    z
      .object({
        index: z.number(),
        ok: z.boolean(),
        error: z.string().optional(),
        result: z
          .object({ warnings: z.array(z.string()).optional(), patchedFile: z.string().optional() })
          .passthrough()
          .optional(),
      })
      .passthrough()
  ),
  reordersApplied: z.array(z.number()).optional(),
});

const server = new Server(
  { name: '@pixelagent/mcp', version: '0.1.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'apply_visual_diff',
      description:
        'Apply a structured visual diff to a source file. Writes a surgical patch, never full file regeneration.',
      inputSchema: {
        type: 'object',
        properties: {
          payload: {
            type: 'object',
            description: 'ApplyPayload from PixelAgent edit panel',
          },
        },
        required: ['payload'],
      },
    },
    {
      name: 'apply_handoff',
      description:
        'Apply every edit in a PixelAgent handoff. Checks each target line first. Edits to one source file are all-or-nothing: if one fails the file is restored. Stylesheet rule edits (CSS Modules, global CSS) are reported one by one. Then applies each reorder by moving the sibling JSX elements as whole blocks, and refuses one with a structured error when the siblings are not plain JSX elements on their own lines in one file or the file no longer matches the handoff.',
      inputSchema: {
        type: 'object',
        properties: {
          handoff: {
            type: 'object',
            description: 'The json object from a PixelAgent handoff ("kind": "pixelagent-handoff")',
          },
        },
        required: ['handoff'],
      },
    },
    {
      name: 'handoff_pr_body',
      description:
        'Build a pull request body in markdown from a PixelAgent handoff and the results apply_handoff returned for it. Reads and writes no files and runs no commands.',
      inputSchema: {
        type: 'object',
        properties: {
          handoff: {
            type: 'object',
            description: 'The same json object that was passed to apply_handoff',
          },
          results: {
            type: 'array',
            description: 'The results array apply_handoff returned, unchanged',
          },
          reordersApplied: {
            type: 'array',
            items: { type: 'number' },
            description:
              'Zero-based indexes into handoff.reorders that you changed in this repository. Leave out when none were.',
          },
        },
        required: ['handoff', 'results'],
      },
    },
    {
      name: 'resolve_element',
      description: 'Resolve a CSS selector to source file, line number, and component name.',
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'CSS selector from PixelAgent' },
          domPath: { type: 'string', description: 'Optional DOM path for disambiguation' },
        },
        required: ['selector'],
      },
    },
    {
      name: 'get_design_tokens',
      description: 'Read Tailwind config, CSS variables, and design tokens from the project.',
      inputSchema: {
        type: 'object',
        properties: {
          projectRoot: {
            type: 'string',
            description: 'Project root path (defaults to PIXELAGENT_PROJECT_ROOT or cwd)',
          },
        },
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'apply_visual_diff': {
        const { payload } = z.object({ payload: ApplyPayloadSchema }).parse(args);
        const result = await applyVisualDiff(PROJECT_ROOT, payload);
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }

      case 'apply_handoff': {
        const { handoff } = z.object({ handoff: HandoffSchema }).parse(args);
        const result = await applyHandoff(PROJECT_ROOT, handoff);
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }

      case 'handoff_pr_body': {
        const { handoff, results, reordersApplied } = HandoffPrBodySchema.parse(args);
        return {
          content: [{ type: 'text', text: formatHandoffPrBody(handoff, results, reordersApplied) }],
        };
      }

      case 'resolve_element': {
        const { selector } = z.object({ selector: z.string() }).parse(args);
        const result = await resolveElement(PROJECT_ROOT, selector);
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }

      case 'get_design_tokens': {
        const root = z
          .object({ projectRoot: z.string().optional() })
          .parse(args ?? {}).projectRoot ?? PROJECT_ROOT;
        const result = await getDesignTokens(resolve(root));
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: { code: 'TOOL_ERROR', message, retryable: false },
          }),
        },
      ],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('PixelAgent MCP server failed:', error);
  process.exit(1);
});
