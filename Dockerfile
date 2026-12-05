FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY server/package*.json ./server/
RUN npm ci --prefix server

COPY client/package*.json ./client/
RUN npm ci --prefix client

COPY . .
RUN npm run build
RUN npm prune --omit=dev --prefix server

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5002

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system app \
  && useradd --system --gid app --home-dir /app app

COPY --from=build --chown=app:app /app/server/package.json ./server/package.json
COPY --from=build --chown=app:app /app/server/node_modules ./server/node_modules
COPY --from=build --chown=app:app /app/server/dist ./server/dist
COPY --from=build --chown=app:app /app/server/data ./server/data
COPY --from=build --chown=app:app /app/client/dist ./client/dist
COPY --from=build --chown=app:app /app/data ./data
COPY --from=build --chown=app:app /app/rule-engine ./rule-engine
COPY --from=build --chown=app:app /app/prompts ./prompts

RUN mkdir -p /app/server/data/runtime && chown -R app:app /app/server/data/runtime
USER app

EXPOSE 5002
CMD ["node", "server/dist/index.js"]
