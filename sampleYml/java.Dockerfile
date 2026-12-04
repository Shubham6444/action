{{builder}}
WORKDIR /src
COPY . .
RUN {{build}} && mkdir /out && cp {{artifact}} /out/app.jar

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=0 /out/app.jar .
ENV SERVER_PORT=8080
USER 10001:10001
EXPOSE 8080
CMD ["java", "-jar", "app.jar"]
