# Front-end structure — AREA web client

This document explains how the web client (`front/`) is organised: how to run it, where each piece of code goes, and how to add a feature.
For the reasons behind the technology choice, see [`technological choice/front.md`](../technological%20choice/front.md).

---

## 1. Tech stack

| Role | Tool |
|---|---|
| UI library | React 19 + TypeScript |
| Build tool / dev server | Vite |
| Component library | Mantine 9 (`core`, `form`, `hooks`, `modals`, `notifications`) |
| Icons | Tabler Icons (`@tabler/icons-react`) |
| Tests | Vitest + Testing Library + jsdom |
| Linter | oxlint |

Planned (described in the technology comparison, not installed yet): React Router for routing, TanStack Query for API calls and caching, zod for validating API responses.

---

## 2. Getting started

**Requirements:** Node.js (LTS) and npm.

```bash
cd front
npm install
npm run dev
```

The dev server runs at <http://localhost:5173>.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the Vite dev server with hot reload |
| `npm run build` | Type-checks (`tsc -b`) then builds the app into `dist/` |
| `npm run preview` | Serves the `dist/` build locally |
| `npm run lint` | Runs oxlint on the project |
| `npm run test` | Runs all tests once (Vitest) |
| `npm run test:watch` | Runs tests in watch mode |

### Environment variables

Vite only exposes variables prefixed with `VITE_` to the client. They are read with `import.meta.env.VITE_XXX`.

| Variable | Description |
|---|---|
| `VITE_API_URL` | Base URL of the back-end API *(to be added with the first API call)* |

Keep a `.env.example` file up to date and never commit `.env`.

---

## 3. Folder structure

```
front/
├── public/              Static files served as-is (favicon…)
├── src/
│   ├── api/             Functions that call the back-end API
│   ├── components/      Reusable UI components
│   ├── hooks/           Custom React hooks (useXxx)
│   ├── i18n/            Translations
│   ├── pages/           One file per page / route
│   ├── types/           Shared TypeScript types (API models…)
│   ├── App.tsx          Root component (layout, routing)
│   └── main.tsx         Entry point: renders App inside the Mantine providers
├── tests/
│   ├── setupTests.ts    Test setup (jest-dom matchers, browser mocks)
│   └── *.test.tsx       Test files
├── index.html           HTML entry loaded by Vite
├── vite.config.ts       Vite + Vitest configuration
├── postcss.config.cjs   PostCSS config required by Mantine (breakpoints)
├── .oxlintrc.json       Linter rules
└── tsconfig*.json       TypeScript configuration (app / node)
```

### What goes where

- **`pages/`** — a page is what a route displays. It puts components together and calls hooks to get data. It should contain little logic of its own.
- **`components/`** — pieces of UI used in several places (a card, a modal, a form). A component only receives data through its props; it does not call the API directly.
- **`hooks/`** — logic that is shared between components: fetching data, form state, auth state…
- **`api/`** — the only place that knows the back-end URLs. Each function sends a request and returns typed data.
- **`types/`** — types shared across the app, mainly the shape of the API objects (`Area`, `Service`, `User`…). Kept free of React code so they could be reused by the mobile client.

---

## 4. Conventions

### Naming

| Kind | Convention | Example |
|---|---|---|
| Component / page | `PascalCase.tsx` | `AreaCard.tsx`, `LoginPage.tsx` |
| Hook | `useCamelCase.ts` | `useAreas.ts` |
| Other files | `camelCase.ts` | `areas.ts` in `api/` |
| Test | same name + `.test.tsx` | `AreaCard.test.tsx` |

### Code

- One component per file.
- Use Mantine components (`Button`, `Stack`, `Group`, `Card`…) and theme values instead of custom CSS when possible.
- The theme (primary colour, radius, colour scheme) is defined in `main.tsx`. Change it there, not in individual components.
- Use Mantine notifications (`notifications.show`) for success and error messages, and `@mantine/modals` for confirmation dialogs.
- Run `npm run lint` and `npm run test` before pushing.

---

## 5. Data flow

```
Page  ──uses──▶  Hook  ──calls──▶  api/  ──HTTP──▶  Back-end (NestJS)
  │                                   │
  └──renders──▶  Components           └── typed with types/
```

1. A **page** calls a **hook** (for example `useAreas()`).
2. The hook calls a function from **`api/`** and handles the loading and error states.
3. The `api/` function sends the request to the back-end and returns data typed with **`types/`**.
4. The page passes the data to **components** through their props.

**Authentication:** the token returned by the back-end is sent in the `Authorization: Bearer <token>` header by the `api/` layer. Where it is stored (memory or HttpOnly cookie) is decided together with the back-end team.

**Errors:** an API error is caught in the hook and shown to the user with a Mantine notification.

---

## 6. Tests

- Tests live in `front/tests/` and end with `.test.ts` or `.test.tsx`.
- Vitest is configured in `vite.config.ts` (`environment: 'jsdom'`, `globals: true`), so `test` and `expect` don't need to be imported.
- `tests/setupTests.ts` adds the jest-dom matchers (`toBeInTheDocument`…) and mocks `window.matchMedia`, which Mantine needs but jsdom doesn't provide.
- Every component rendered in a test must be wrapped in a `<MantineProvider>`:

```tsx
import { MantineProvider } from '@mantine/core'
import { render, screen } from '@testing-library/react'
import App from '../src/App'

test('renders Hello World', () => {
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  )
  expect(screen.getByText('Hello World')).toBeInTheDocument()
})
```

---

## 7. Adding a feature

Checklist for adding a new page that displays data from the back-end:

1. Add the types of the API objects in `src/types/`.
2. Add the API call in `src/api/`.
3. Add a hook in `src/hooks/` that uses this call.
4. Create the reusable UI pieces in `src/components/`.
5. Create the page in `src/pages/` and add its route in `App.tsx`.
6. Write a test in `tests/`.
7. Run `npm run lint`, `npm run test` and `npm run build`.

---

## 8. Build and deployment

- `npm run build` produces static files in `dist/`.
- In production, `dist/` is served by nginx in a multi-stage Docker image (Node to build, nginx to serve), started with the rest of the project through Docker Compose.
- `npm run preview` can be used to check the production build locally.

**CI:** the front-end checks (`npm ci`, `lint`, `test`, `build`) still have to be added to `.github/workflows/ci.yml`.