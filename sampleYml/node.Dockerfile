ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
{{managerSetup}}
COPY . .
RUN {{install}}
{{build}}
FROM node:${NODE_VERSION}-bookworm-slim AS production
WORKDIR /app
{{managerSetup}}
ENV NODE_ENV=production HOST=0.0.0.0 HOSTNAME=0.0.0.0 PORT={{port}}
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE {{port}}
CMD {{command}}
