ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
{{managerSetup}}
COPY . .
RUN {{install}}
RUN {{buildCommand}}

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx.production.conf /etc/nginx/conf.d/default.conf
COPY --from=build {{outputCopy}}
EXPOSE 8080
