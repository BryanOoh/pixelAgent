# pixelagent

Point at your running React app, change what you see, and your AI agent gets the exact diff.

PixelAgent is a toolbar you mount in development. Click an element on the real page, leave a note or change its type, spacing, colour and motion by hand, and it turns that into a precise instruction (selector, source file and line, old value, new value) for Claude Code, Codex, Cursor or Gemini CLI.

## Install

Open your project in your agent and paste this:

```
Install PixelAgent in this project: run `npx pixelagent setup` and do every step it prints.
```

Or by hand:

```bash
npm install pixelagent
```

```tsx
import { PixelAgent } from 'pixelagent';

export default function App() {
  return (
    <>
      <YourApp />
      {process.env.NODE_ENV !== 'production' && <PixelAgent />}
    </>
  );
}
```

That's enough to annotate, edit, and copy changes to your agent. On Vite, the plugins in [`@pixelagent/mcp`](https://www.npmjs.com/package/@pixelagent/mcp) let Apply write to your source files.

Screenshots, the feature list and what each framework supports are in the [README on GitHub](https://github.com/BryanOoh/pixelAgent#readme).

## License

MIT
