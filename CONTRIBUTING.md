# Development

Use Node.js 26 and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm package
```

`pnpm package` writes `chaomao-<version>.vsix` to the root folder. The README inside the package leaves out the block between the `screenshots` comments, because its images are only in this repository.

## Before you distribute a package

- Do not bundle Anthropic's Claude Agent SDK ("All rights reserved"). `esbuild.mjs` replaces it with a loader for the copy that the user downloads, and `test:vsix` checks the package. When the adapter changes its SDK version, update `claudeSdkRelease` in `src/chat/claudeSdk.ts`; the build fails until it matches the lockfile.
- Do not read or send Claude tokens. Anthropic does not allow other developers to handle them.
- When a dependency changes, compare the bundled code with `ThirdPartyNotices.txt`.
- VS Code ties stored accounts and chats to `publisher.name` in the manifest. Changing either one makes existing data invisible to the new version.

## Tests in VS Code

These run on Linux with Xvfb and Bash. They open a real VS Code with simulated CLIs, a temporary home folder and a local DevTools port, so run them only on a computer that you trust.

```sh
xvfb-run -a pnpm test:integration
xvfb-run -a pnpm test:visual
xvfb-run -a pnpm test:vsix --reader
pnpm build && xvfb-run -a node test/integration/routing.mjs
```

- `VSCODE_VERSION=1.106.0` selects one version. The default is 1.106.0 and the current stable version.
- `test:visual` writes screenshots with sample data to `out/screenshots/`. Add `--reader` or `--chat` for the chat.
- `test:vsix` installs the package that `pnpm package` made.
- `ROUTING_CAPTURE` sets the folder for the screenshots of `routing.mjs`.

## Manual checks

Use a separate VS Code data folder, extension folder and home folder, with test accounts.

- Add a Claude and a Codex account, sign in, and check the email, plan, both limits, reset times and terminal. Repeat with background updates turned off.
- On macOS, check access to the Keychain. On Windows, open and close terminals with cmd and PowerShell, delete a test home folder while usage loads, and share the configuration without the right to create links.
- With Remote SSH or WSL, check that the CLI runs on the remote machine and that **Open home folder** opens the right folder there.
