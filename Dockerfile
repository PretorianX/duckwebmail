FROM node:24-alpine AS build

WORKDIR /app

# package-lock resolves the design-system via a local file: tarball; copy it
# before npm ci (the later COPY . . is too late for install).
COPY .npmrc package.json package-lock.json pretorianx-mailduck-design-system-*.tgz ./
RUN --mount=type=secret,id=node_auth_token \
    NODE_AUTH_TOKEN=$(cat /run/secrets/node_auth_token) npm ci

COPY . .
RUN npm run build

FROM node:24-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/dist ./dist
COPY server.mjs ./server.mjs

EXPOSE 8002

CMD ["node", "server.mjs"]


