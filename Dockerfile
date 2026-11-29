FROM node:24-alpine AS build

WORKDIR /app

COPY .npmrc package.json package-lock.json ./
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


