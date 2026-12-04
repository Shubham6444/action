FROM dart:stable AS build
WORKDIR /app
COPY . .
RUN dart pub get && dart compile exe {{entry}} -o /out/app

FROM debian:bookworm-slim
COPY --from=build /runtime/ /
COPY --from=build /out/app /usr/local/bin/app
USER 10001:10001
CMD ["app"]
