# The site as it runs on our Kubernetes: docker build --platform linux/amd64 -t quiz .
# `bun src/prepare.ts` before a new version starts, then `bun src/server.ts`. Settings: src/server.ts.
# The same image keeps people's pictures and videos, as a second container: `bun src/files.ts`. Settings: src/files.ts.
FROM oven/bun:1.4.3-slim@sha256:14a223fa35747ec728bce300ef85888bc5f7958164d15bbba6a54b22b52a3288 AS bun

# The app's screens as they are now: the phones that have the app fetch them from the site, so a release of the site is one of the app too (docs/app.md).
FROM bun AS app
WORKDIR /site
COPY package.json bun.lock bunfig.toml ./
COPY app/package.json app/
RUN bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY app app
COPY src src
RUN cd app && CI=1 EXPO_NO_TELEMETRY=1 bunx --bun expo export --platform ios --platform android --output-dir /export && cd .. && bun app/update.ts /export /made

FROM bun AS build
WORKDIR /site
COPY package.json bun.lock bunfig.toml ./
COPY app/package.json app/
RUN bun install --frozen-lockfile --ignore-scripts --filter bible-quiz
COPY . .
# The packages stay as they are, each with its package.json, and not in one bundle: a scanner sees every one of them, also those of the pages.
RUN bun run build && rm -rf node_modules && bun install --frozen-lockfile --ignore-scripts --production --filter bible-quiz

# What makes people's pictures and videos ready (src/files.ts), in one file each and with nothing to install: https://github.com/wader/static-ffmpeg
FROM mwader/static-ffmpeg:9.1-1@sha256:52d9dd0ea1d6521e6205634f27bb187860b1c5a4bb8f7f1279aded27184ae138 AS ffmpeg

# No shell and no package manager: only Bun and what it needs. This is what Bun's own "distroless" image is made of, with the newest fixes of its system.
FROM gcr.io/distroless/base-nossl-debian13:nonroot@sha256:a6d287ece9070d33e24682f426e24c95f3ee30ca5a5ffc0826d6be87aba0441b
COPY --from=build /usr/local/bin/bun /usr/local/bin/bun
COPY --from=ffmpeg /ffmpeg /ffprobe /usr/local/bin/
WORKDIR /site
ENV NODE_ENV=production BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
COPY --from=build /site/package.json /site/tsconfig.json /site/server.json ./
COPY --from=build /site/node_modules ./node_modules
COPY --from=build /site/dist ./dist
COPY --from=app /made ./dist
COPY --from=build /site/migrations ./migrations
COPY --from=build /site/content ./content
COPY --from=build /site/scripts/quizzes ./scripts/quizzes
COPY --from=build /site/src ./src
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/bun"]
CMD ["src/server.ts"]
