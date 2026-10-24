# Volcore Host

Volcore Host is the separate desktop application for contributing spare hardware to the Volcore marketplace.

## Phase 1 status

- Tauri 2 + React + TypeScript shell is in `desktop/`.
- The UI is navigable across Overview, Resources, Jobs, Earnings, Activity, and Settings.
- First-launch onboarding, local preference persistence, demo resource metrics, simulated jobs, demo earnings, and Start/Pause/Resume are implemented.
- All demo-backed values are labeled. The native Rust command reports the current integration boundary without claiming real hardware metrics.

## Run the frontend preview

```bash
npm install
npm run dev
```

The Vite preview is available at `http://localhost:1420`.

## Run the Tauri desktop shell

```bash
npm run tauri dev
```

Rust and the Windows WebView2/Tauri prerequisites are required for this command. Native hardware detection, tray behavior, and real backend services remain Phase 2/3 work.
