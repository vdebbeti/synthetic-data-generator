# Synthetic Data Generator

An open-source, standalone workbench for generating clinical-trial test data from eCRF specifications, creating SDTM mappings, reviewing golden-rule checks, and producing an audit package.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The active run is saved in the browser using IndexedDB; no account, database, or hosted service is required.

## AI generation with your own key

AI generation is bring-your-own-key only. Users select a provider and enter their own API key for the generation request. The workbench does not use deployment environment keys or store a submitted key.

## Deployment

Deploy as a standard Next.js application (for example to Vercel, Docker, or any Node-compatible host). No API-key environment variables are required or used.

## Notes

This tool creates synthetic data and programming artifacts for development and testing. It must not be used with real participant data or treated as a substitute for validated production processes.
