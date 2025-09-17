# Subtitle Generation Tool (Fusion Starter)

A production-ready full-stack React application for generating, analyzing, and translating subtitles for video content using AI. Built with modern tooling and best practices.

## Features

- Upload MP4/MOV videos (up to 500MB)
- Generate standard and speaker-diarized subtitles (SRT)
- Censor explicit content in subtitles
- Show transcription confidence (color-coded)
- Translate subtitles to multiple languages
- Generate bias & content analysis reports
- Edit and download subtitles directly in the browser
- SPA routing with React Router 6
- Type-safe API communication via shared interfaces

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite, TailwindCSS 3, Radix UI, Lucide React icons
- **Backend**: Express server integrated with Vite dev server
- **Testing**: Vitest
- **UI**: Radix UI + TailwindCSS 3
- **State/Query**: React Query
- **Other**: Axios, Framer Motion, React Dropzone

## Project Structure

```
client/                   # React SPA frontend
├── pages/                # Route components (Index.tsx = home)
├── components/ui/        # Pre-built UI component library
├── App.tsx               # App entry point and SPA routing
└── global.css            # TailwindCSS 3 theming and global styles

server/                   # Express API backend
├── index.ts              # Main server setup (express config + routes)
└── routes/               # API handlers

shared/                   # Shared types/interfaces
```

## Getting Started

### Prerequisites

- [PNPM](https://pnpm.io/) (recommended)
- Node.js 18+

### Install dependencies

```bash
pnpm install
```

### Development

Start both client and server (single port, hot reload):

```bash
pnpm dev
```

### Build for Production

```bash
pnpm build
```

### Start Production Server

```bash
pnpm start
```

### Type Checking

```bash
pnpm typecheck
```

### Run Tests

```bash
pnpm test
```

## Usage

1. Open the app in your browser (`http://localhost:8080`).
2. Upload a video file (MP4 or MOV).
3. Select desired options (diarization, censoring, translation, etc.).
4. Click "Process Video" and wait for results.
5. Review, edit, and download subtitles or reports.

## Customization

- **Add new colors**: Edit `client/global.css` and `tailwind.config.ts`.
- **Add new API routes**: See `server/routes/` and register in `server/index.ts`.
- **Add new pages**: Create in `client/pages/` and add route in `client/App.tsx`.

## Deployment

- Build: `pnpm build`
- Deploy to cloud: Netlify or Vercel (MCP integrations supported)
- Binary: Self-contained executables for Linux, macOS, Windows

## License

MIT

---

For more details, see [AGENTS.md](./AGENTS.md).
