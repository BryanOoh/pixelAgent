import { relative, resolve, sep } from 'node:path';
import { parse } from '@babel/parser';
// @babel/traverse and @babel/generator ship dual CJS/ESM with interop quirks
// — grab the real callable through `.default` when present.
import _traverse from '@babel/traverse';
import _generate from '@babel/generator';
import * as t from '@babel/types';
import type { Plugin } from 'vite';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const traverse: typeof _traverse = (_traverse as any).default ?? _traverse;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const generate: typeof _generate = (_generate as any).default ?? _generate;

export const PIXELAGENT_SOURCE_ATTR = 'data-pa-src';
/**
 * Source stamp for react-three-fiber objects, as `tag@file:line`. A plain prop,
 * because R3F reads a dashed prop as a path into the object and throws when
 * the path is missing.
 */
export const THREE_SOURCE_PROP = 'paSrc';
/**
 * Where plain three.js code made an object, material or light, as
 * `variable@file:line`. It names the place for a reader; the values shown on
 * the page are often computed elsewhere, so nothing is patched at this line.
 */
export const THREE_MADE_PROP = 'paMade';
export const PIXELAGENT_COMMIT_META = 'pixelagent-commit';

export interface PixelagentSourcePluginOptions {
  /** Project root used to compute relative source paths. Defaults to Vite config root. */
  projectRoot?: string;
  /**
   * File extensions to transform. Defaults to `.tsx`, `.jsx`.
   * `.ts`/`.js` are skipped — no JSX, faster builds.
   */
  include?: RegExp;
  /**
   * Also transform production builds. Off by default. Ships relative source
   * paths in the bundle, so enable it for preview deployments only.
   */
  build?: boolean;
  /**
   * Commit the build was made from. Written to the built HTML as
   * `<meta name="pixelagent-commit">` so a handoff can name it.
   */
  commit?: string;
}

const DEFAULT_INCLUDE = /\.(tsx|jsx)$/;

const DOM_TAGS = new Set(
  (
    'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup option output p picture pre progress q rp rt ruby s samp script search section select slot small source span strong style sub summary sup table tbody td template textarea tfoot th thead time title tr track u ul var video wbr ' +
    'svg animate animateMotion animateTransform circle clipPath defs desc ellipse feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter foreignObject g image line linearGradient marker mask metadata mpath path pattern polygon polyline radialGradient rect set stop switch symbol text textPath tspan use view'
  ).split(' ')
);

const THREE_CLASS = /^(Object3D|Group|Points|\w*(Mesh|Line|LineSegments|LineLoop|Sprite|Light|Material))$/;
const THREE_COMPONENT_SOURCE = /^@react-three\/(?!fiber$)/;

/**
 * Vite plugin: walks JSX opening elements and injects
 * `data-pa-src="relative/path.tsx:42"` so PixelAgent can resolve the source
 * file & line for any DOM node without relying on React fiber `_debugSource`
 * (removed in React 19).
 *
 * Runs on the dev server only unless `build: true` is passed.
 */
export function pixelagentSourcePlugin(
  options: PixelagentSourcePluginOptions = {}
): Plugin {
  const include = options.include ?? DEFAULT_INCLUDE;
  let projectRoot = options.projectRoot ? resolve(options.projectRoot) : process.cwd();

  return {
    name: 'pixelagent-source-inject',
    apply: options.build ? undefined : 'serve',
    enforce: 'pre',
    transformIndexHtml: options.commit
      ? () => [
          {
            tag: 'meta',
            attrs: { name: PIXELAGENT_COMMIT_META, content: options.commit },
            injectTo: 'head',
          },
        ]
      : undefined,
    configResolved(config) {
      if (!options.projectRoot) {
        projectRoot = resolve(config.root);
      }
    },
    transform(code, id) {
      // Strip Vite query suffix (?v=, ?t=, ?import) before extension check.
      const cleanId = id.split('?')[0];
      if (!include.test(cleanId)) return null;
      return stampSource(code, cleanId, projectRoot);
    },
  };
}

/**
 * Stamps every JSX opening element of one file, and every object, material and
 * light it makes with `new` from `three`, with its source location.
 * Returns null when the file is in node_modules, does not parse or has neither.
 */
export function stampSource(
  code: string,
  cleanId: string,
  projectRoot: string
): { code: string; map: ReturnType<typeof generate>['map'] } | null {
  if (cleanId.includes(`${sep}node_modules${sep}`) || cleanId.includes('/node_modules/')) {
    return null;
  }

  let ast;
  try {
    ast = parse(code, {
      sourceType: 'module',
      plugins: ['jsx', 'typescript'],
      errorRecovery: true,
    });
  } catch {
    return null;
  }

  const relPath = relative(projectRoot, cleanId).split(sep).join('/');
  let mutated = false;
  const threeComponents = new Set<string>();
  const threeNamespaces = new Set<string>();
  const threeClasses = new Map<string, string>();
  const made = new Set<t.Node>();

  traverse(ast, {
    ImportDeclaration(path) {
      if (path.node.source.value === 'three') {
        for (const specifier of path.node.specifiers) {
          if (!t.isImportSpecifier(specifier)) threeNamespaces.add(specifier.local.name);
          else if (t.isIdentifier(specifier.imported)) {
            threeClasses.set(specifier.local.name, specifier.imported.name);
          }
        }
      }
      if (!THREE_COMPONENT_SOURCE.test(path.node.source.value)) return;
      for (const specifier of path.node.specifiers) threeComponents.add(specifier.local.name);
    },
    NewExpression: {
      exit(path) {
        const { node, parent } = path;
        const { callee } = node;
        const className = t.isIdentifier(callee)
          ? threeClasses.get(callee.name)
          : t.isMemberExpression(callee) &&
              t.isIdentifier(callee.object) &&
              threeNamespaces.has(callee.object.name) &&
              t.isIdentifier(callee.property)
            ? callee.property.name
            : undefined;
        if (!className || !THREE_CLASS.test(className) || !node.loc || made.has(node)) return;
        made.add(node);
        const target = t.isVariableDeclarator(parent)
          ? parent.id
          : t.isAssignmentExpression(parent)
            ? parent.left
            : null;
        const name = t.isIdentifier(target) ? target.name : className;
        path.replaceWith(
          t.callExpression(t.memberExpression(t.identifier('Object'), t.identifier('assign')), [
            node,
            t.objectExpression([
              t.objectProperty(
                t.identifier(THREE_MADE_PROP),
                t.stringLiteral(`${name}@${relPath}:${node.loc.start.line}`)
              ),
            ]),
          ])
        );
        mutated = true;
      },
    },
    JSXOpeningElement(path) {
      const node = path.node;
      // Note: a component of the user's own that spreads its props onto
      // a three.js object still gets the DOM attribute, and a lowercase tag
      // that is neither DOM nor three.js gets the three.js prop.
      const name = node.name;
      const isFragment =
        (t.isJSXIdentifier(name) && name.name === 'Fragment') ||
        (t.isJSXMemberExpression(name) && name.property.name === 'Fragment');
      if (isFragment) return;
      let attrName = PIXELAGENT_SOURCE_ATTR;
      if (t.isJSXIdentifier(node.name)) {
        const tag = node.name.name;
        if (!/^[a-z]/.test(tag)) {
          if (threeComponents.has(tag)) return;
        } else if (!DOM_TAGS.has(tag) && !tag.includes('-')) {
          attrName = THREE_SOURCE_PROP;
        }
      }
      // Skip <></> fragments (parser yields JSXFragment, not JSXOpeningElement,
      // but defensive guard for unusual names).
      if (t.isJSXMemberExpression(node.name) || t.isJSXNamespacedName(node.name)) {
        // Custom components — still tag them.
      }

      // Already has data-pa-src? Don't overwrite (HMR re-runs, user-added).
      const hasOurAttr = node.attributes.some(
        (attr) =>
          t.isJSXAttribute(attr) &&
          t.isJSXIdentifier(attr.name) &&
          attr.name.name === attrName
      );
      if (hasOurAttr) return;

      const line = node.loc?.start.line;
      if (typeof line !== 'number') return;

      const location = `${relPath}:${line}`;
      const value =
        attrName === THREE_SOURCE_PROP && t.isJSXIdentifier(node.name)
          ? `${node.name.name}@${location}`
          : location;
      node.attributes.push(
        t.jsxAttribute(
          t.jsxIdentifier(attrName),
          t.stringLiteral(value)
        )
      );
      mutated = true;
    },
  });

  if (!mutated) return null;

  const output = generate(ast, {
    retainLines: true,
    compact: false,
    sourceMaps: true,
    sourceFileName: cleanId,
  });

  return {
    code: output.code,
    map: output.map ?? null,
  };
}
