FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
COPY src src
# Les tests demandent Docker : ils se lancent hors de l'image, avec « mvn verify ».
RUN --mount=type=cache,target=/root/.m2 mvn -q -B package -DskipTests

FROM eclipse-temurin:21-jre
# LibreOffice convertit les DOCX et PPTX, Poppler dessine les pages scannées et Tesseract les lit.
# Carlito et Caladea ont les mêmes largeurs que Calibri et Cambria : la mise en page est respectée.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libreoffice-writer-nogui libreoffice-impress-nogui \
        poppler-utils tesseract-ocr tesseract-ocr-fra \
        fonts-liberation fonts-dejavu-core fonts-crosextra-carlito fonts-crosextra-caladea \
    && rm -rf /var/lib/apt/lists/*
# Le volume des documents reprend le propriétaire de ce dossier à sa création.
RUN useradd --system --uid 10001 studyhub && install -d -o studyhub /data/fichiers
WORKDIR /app
COPY --from=build /src/target/studyhub.jar app.jar
USER studyhub
EXPOSE 8080
ENTRYPOINT ["java", "-Xmx512m", "-jar", "app.jar"]
