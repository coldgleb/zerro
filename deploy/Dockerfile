FROM node:24-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.4.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY . .
# Stamped into the page as its release.
ARG COMMIT
ENV VERCEL_GIT_COMMIT_SHA=$COMMIT
RUN pnpm build:app && find dist -name '*.map' -delete

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
USER 1000:1000
