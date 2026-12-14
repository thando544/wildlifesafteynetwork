# Wildlife Safety Network (WSN)

Wildlife Safety Network (WSN) is a community-focused platform for citizens of Victoria Falls to report wildlife sightings near people and view where animals have been seen. The goal is to help residents and visitors stay informed, avoid dangerous encounters, and share timely safety information.

> WSN is under active development.

## Project Goals

- Allow users to report animals seen near people or public areas.
- Help people view recent wildlife locations and nearby safety alerts.
- Encourage fast, community-based reporting of potential wildlife risks.
- Support responsible wildlife safety through clear, location-based information.

## Applications

This repository is organized into separate applications:

```text
apps/
|-- backend/    REST API and server-side application
|-- frontend/   Web application
`-- mobile/     Mobile application
```

Frontend work is separate from the backend foundation; mobile development is planned.

## Technology

### Backend

- Node.js
- Express.js
- CORS
- ES modules

## Getting Started

### Prerequisites

- Node.js 24
- npm

### Backend Setup

From the repository root:

```bash
cd apps/backend
npm ci
npm run build
npm start
```

The backend currently starts on port `3001`.

```text
http://localhost:3001
```

For TypeScript development with automatic reload:

```bash
npm run dev
```

## API Status

The TypeScript backend provides liveness and database readiness endpoints, versioned API routing, and a WebSocket foundation that requires a future authentication adapter. Authentication, reporting, user management, alerts and map endpoints are not yet implemented.

## Development Status

Completed:

- Backend project initialization
- Express server setup
- Strict TypeScript ES module configuration
- PostgreSQL pool and transaction infrastructure
- Validated WebSocket contracts and lifecycle
- Automated foundation tests

Planned:

- Wildlife sighting reports
- Report location and timestamp fields
- Animal type and encounter details
- Public safety alerts
- Recent sightings map
- User authentication
- Web frontend
- Mobile application
- Migration baseline and PostGIS provisioning
- Input validation and moderation
- Tests and API documentation

## Contributing

1. Create a feature branch from `main`.
2. Make focused changes and test them locally.
3. Use clear commit messages, for example:

   ```text
   feat(backend): add wildlife report endpoint
   fix(backend): validate sighting coordinates
   docs: update backend setup instructions
   ```

4. Open a pull request with a summary of the changes.

## Backend foundation

See [backend architecture](docs/backend/architecture.md) for the TypeScript runtime, database setup, API boundaries, WebSocket authentication policy, verification commands and migration limitations. Existing JavaScript drafts are preserved but are not the production entry point.
