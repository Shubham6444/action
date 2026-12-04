FROM rust:1-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --release {{locked}} --bin {{binary}} --target-dir /out

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/release/{{binary}} /usr/local/bin/app
USER 10001:10001
ENV PORT=8080
EXPOSE 8080
CMD ["app"]
