FROM node:24.22.3-bookworm-slim AS base
ENV CI=true COREPACK_HOME=/opt/corepack PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app
RUN apt-get update \
	&& apt-get install -y --no-install-recommends openssl ca-certificates \
	&& rm -rf /var/lib/apt/lists/*

FROM base AS manifests
COPY . /src
RUN cd /src && mkdir /manifests && cp --parents -r \
	package.json pnpm-lock.yaml pnpm-workspace.yaml deploy \
	backend/package.json backend/prisma.config.ts backend/prisma \
	backend/src/providers/env $(ls -d .npmrc vendor 2>/dev/null) /manifests \
	&& if [ -d clients ]; then find clients -mindepth 2 -maxdepth 2 \
	-name package.json -exec cp --parents {} /manifests \;; fi

FROM base AS installed
COPY --from=manifests /manifests ./
RUN corepack enable && corepack install

FROM installed AS build
RUN pnpm install --frozen-lockfile
COPY . .
ARG SITE_ORIGIN
RUN NODE_ENV=production pnpm build
RUN mkdir -p /built/clients && for made in clients/*/build clients/*/dist; do \
	if [ -d "$made" ]; then cp --parents -r "$made" /built; fi; done

FROM installed AS production
RUN pnpm install --prod --frozen-lockfile \
	&& node deploy/shed.ts \
	&& pnpm --filter ./backend exec prisma version \
	&& rm -rf /root/.cache /root/.local
COPY backend ./backend
COPY --from=build /built ./
ENV NODE_ENV=production HOST=0.0.0.0
USER node
WORKDIR /app/backend
CMD ["node", "src/wiring/server/index.ts"]
