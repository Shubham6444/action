ARG RUBY_VERSION=3.4
FROM ruby:${RUBY_VERSION}-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential git pkg-config libpq-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV RAILS_ENV=production RACK_ENV=production BUNDLE_WITHOUT=development:test PORT={{port}}
COPY --chown=10001:10001 . .
RUN bundle install
{{build}}
USER 10001:10001
{{expose}}
CMD {{command}}
