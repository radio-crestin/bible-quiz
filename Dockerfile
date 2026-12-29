# The site as it runs on our Kubernetes: docker build --platform linux/amd64 -t quiz .
# `bun src/prepare.ts` before a new version starts, then `bun src/server.ts`. Settings: src/server.ts.
FROM oven/bun:1.4.3-slim@sha256:14a223fa35747ec728bce300ef85888bc5f7958164d15bbba6a54b22b52a3288 AS build
WORKDIR /site
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
# The packages stay as they are, each with its package.json, and not in one bundle: a scanner sees every one of them, also those of the pages.
RUN bun run build && rm -rf node_modules && bun install --frozen-lockfile --ignore-scripts --production

# No shell and no package manager: only Bun and what it needs.
FROM oven/bun:1.4.3-distroless@sha256:1aaa515018b0b37d95dbdebd55d1b7f37ad258a6289ba63e4bc3b9c9e3038697
WORKDIR /site
ENV NODE_ENV=production BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
COPY --from=build /site/package.json /site/tsconfig.json /site/server.json ./
COPY --from=build /site/node_modules ./node_modules
COPY --from=build /site/dist ./dist
COPY --from=build /site/migrations ./migrations
COPY --from=build /site/content ./content
COPY --from=build /site/scripts/ready ./scripts/ready
COPY --from=build /site/src ./src
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/bun"]
CMD ["src/server.ts"]
