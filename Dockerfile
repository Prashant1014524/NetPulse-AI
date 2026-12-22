FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY backend/package*.json ./backend/
RUN npm ci --prefix backend

COPY frontend/package*.json ./frontend/
RUN npm ci --prefix frontend

COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY data/ ./data/
COPY prompts/ ./prompts/
RUN npm run build
RUN npm prune --omit=dev --prefix backend

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5002

RUN groupadd --system app \
  && useradd --system --gid app --home-dir /app app

COPY --from=build --chown=app:app /app/backend/package.json ./backend/package.json
COPY --from=build --chown=app:app /app/backend/node_modules ./backend/node_modules
COPY --from=build --chown=app:app /app/backend/dist ./backend/dist
COPY --from=build --chown=app:app /app/backend/data ./backend/data
COPY --from=build --chown=app:app /app/frontend/dist ./frontend/dist
COPY --from=build --chown=app:app /app/data ./data
COPY --from=build --chown=app:app /app/prompts ./prompts
COPY --chown=app:app scripts/smoke.mjs ./scripts/smoke.mjs

RUN mkdir -p /app/backend/data/runtime && chown -R app:app /app/backend/data/runtime
USER app

EXPOSE 5002
CMD ["node", "backend/dist/index.js"]
