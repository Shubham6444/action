FROM alpine:3 AS build
WORKDIR /src
COPY . .
RUN mkdir /site && find . -type f ! -path '*/.*' \( \
    -iname '*.html' -o -iname '*.css' -o -iname '*.js' -o -iname '*.mjs' \
    -o -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.gif' \
    -o -iname '*.svg' -o -iname '*.ico' -o -iname '*.webp' -o -iname '*.avif' \
    -o -iname '*.woff' -o -iname '*.woff2' -o -iname '*.ttf' -o -iname '*.otf' \
    -o -iname '*.webmanifest' -o -iname '*.wasm' -o -iname '*.mp4' -o -iname '*.webm' \
    -o -name 'robots.txt' -o -name 'sitemap.xml' \) \
    -exec sh -c 'for file do mkdir -p "/site/$(dirname "$file")"; cp "$file" "/site/$file"; done' sh {} +

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx.production.conf /etc/nginx/conf.d/default.conf
COPY --from=build /site /usr/share/nginx/html
EXPOSE 8080
