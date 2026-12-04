ARG DOTNET_VERSION={{version}}
FROM mcr.microsoft.com/dotnet/sdk:${DOTNET_VERSION} AS build
WORKDIR /src
COPY . .
RUN {{publish}}

FROM mcr.microsoft.com/dotnet/{{runtime}}:${DOTNET_VERSION}
WORKDIR /app
COPY --from=build /out .
ENV ASPNETCORE_URLS=http://0.0.0.0:8080
USER 10001:10001
{{expose}}
CMD {{command}}
