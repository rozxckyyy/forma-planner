FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY app ./app
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY next.config.ts tsconfig.json postcss.config.mjs tailwind.config.mjs ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 FORMA_DB_PATH=/app/.forma-data/forma.sqlite
RUN install -d -m 0700 -o node -g node /app/.forma-data
COPY --from=build --chown=node:node /app/.next/standalone ./
USER node
EXPOSE 3000
CMD ["node", "server.js"]
