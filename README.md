# ATC Simulator Prototype

A lightweight desktop-playable ATC radar simulator prototype built with TypeScript, React, and HTML5 Canvas. The goal is to keep the core simulation logic modular and realistic while making it easy to run locally in a browser.

## Tech Stack Choice
- **TypeScript + React + Vite**: fast local iteration, strong typing for simulation data, simple UI state handling.
- **HTML5 Canvas**: high-performance 2D rendering for radar sweeps/targets without WebGL overhead.
- **Optional OpenAI voice STT**: microphone commands transcribed via OpenAI through a local dev proxy.

This stack balances performance (canvas-based rendering at 60 FPS), realism (deterministic sim loop), and ease of local use.

## Run Locally
1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Fetch high-detail Auckland coastline data:
   ```bash
   npm run fetch:map
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Open the URL shown in the terminal.

## Voice Input (Optional)
The push-to-talk voice button (`V` key) now sends audio to an OpenAI STT proxy built into the Vite dev server (`/api/transcribe`).

1. Create `.env.local` in the project root:
   ```bash
   OPENAI_API_KEY=your_openai_api_key_here
   OPENAI_STT_MODEL=whisper-1
   ```
2. Restart the app:
   ```bash
   npm run dev
   ```

Optional: override the browser endpoint:
```bash
VITE_STT_ENDPOINT=/api/transcribe npm run dev
```

## Controls
- **Drag**: pan the radar map.
- **Scroll**: zoom in/out (distance scale updates automatically).
- **Click aircraft**: select a target.
- **Command input**: type instructions and hit Enter.
- **Voice PTT**: hold/release `V` (or use the Voice panel buttons).
- **Runway panel**: set the active runway and toggle STAR overlays.

Supported commands (semicolon-separated):
- `HDG 270` or `H 270`
- `SPD 210` or `S 210`
- `ALT 5000` or `A 5000`
- `VS -1000` or `V -1000`
- `APP` or `APP 05R/23L` (assign approach only; no guidance)

## Architecture (High-Level)

```mermaid
flowchart LR
  UI["React UI Panel"] -->|"commands"| CommandParser["Command Parser"]
  CommandParser -->|"apply"| World["World State"]
  Input["Mouse/Keyboard Input"] --> ViewState["View State"]
  World -->|"fixed-step update"| Simulation["Simulation Loop"]
  Simulation --> World
  World --> Render["Radar Renderer"]
  ViewState --> Render
  Render --> Canvas["Canvas Radar View"]
```

**Modules:**
- `src/sim/`: deterministic simulation core (aircraft physics, commands, world state).
- `src/render/`: radar rendering and world/screen coordinate transforms.
- `src/App.tsx`: orchestration layer (loop, UI, input bindings).

## Extending the Prototype
- Replace the placeholder runway layout with SVG-based airspace maps.
- Add more detailed approach logic, holdings, and conflict alerts.
- Increase traffic density or add new sectors by expanding `World` and spawn logic.

## NZAA Procedures
The prototype includes a Auckland International (NZAA) procedure overlay with runway 05R/23L, ILS centerlines, and a small set of STAR polylines. STARs are simplified polylines derived from published fix coordinates and are intended for radar visualization rather than strict nav guidance. If you need full, exact STAR sequencing, expand `src/sim/procedures/nzaa.ts` with additional fixes and transitions.

## Notes
This is an early scaffold: realistic acceleration, turn-rate limits, and vertical-rate constraints are already modeled. The system is structured so you can plug in more detailed avionics/ATC procedures without reworking the rendering layer.

## Map Data
The basemap uses a local GeoJSON land polygon. A placeholder polygon ships in the repo so the app runs out of the box. For a high-detail Auckland coastline, run `npm run fetch:map` to download OpenStreetMap coastline segments via Overpass and clip them to the Auckland region, replacing the local coastline file. This uses OpenStreetMap data under the ODbL license; include attribution if you redistribute the data or the resulting map.
