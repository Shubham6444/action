const fs = require("node:fs");
const path = require("node:path");

const sampleDir = path.join(__dirname, "sampleYml");
const dockerfile = "Dockerfile.production";
const nginxConfig = "nginx.production.conf";
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";

function render(name, values) {
  return fs.readFileSync(path.join(sampleDir, name), "utf8").replace(
    /\{\{(\w+)\}\}/g,
    (_, key) => {
      if (!Object.hasOwn(values, key)) throw new Error("Missing template value " + key);
      return values[key];
    },
  );
}

function nodePlan(project) {
  const { has, read, framework, warn } = project;
  const manifest = JSON.parse(read("package.json").replace(/^\uFEFF/, ""));
  const scripts = manifest.scripts || {};
  const declared = /^(npm|pnpm|yarn|bun)@([\w.+-]+)$/.exec(manifest.packageManager || "");
  const manager = declared?.[1] || (
    has("pnpm-lock.yaml") ? "pnpm" :
    has("yarn.lock") ? "yarn" :
    has("bun.lock") || has("bun.lockb") ? "bun" : "npm"
  );
  const modernYarn = manager === "yarn" && (
    has(".yarnrc.yml") || /^__metadata:/m.test(read("yarn.lock")) ||
    Number(declared?.[2].split(".")[0]) >= 2
  );
  const managerSetup = {
    npm: "",
    pnpm: "RUN npm install --global pnpm@" + (declared?.[2] || "10"),
    yarn: modernYarn ? "RUN corepack enable" :
      "RUN npm install --global yarn@" + (declared?.[2] || "1"),
    bun: "RUN npm install --global bun@" + (declared?.[2] || "1"),
  }[manager];
  const install = {
    npm: has("package-lock.json") || has("npm-shrinkwrap.json") ? "npm ci" : "npm install",
    pnpm: "pnpm install" + (has("pnpm-lock.yaml") ? " --frozen-lockfile" : " --no-frozen-lockfile"),
    yarn: modernYarn ? "yarn install --immutable" :
      "yarn install" + (has("yarn.lock") ? " --frozen-lockfile" : ""),
    bun: "bun install" + (has("bun.lock") || has("bun.lockb") ? " --frozen-lockfile" : ""),
  }[manager];
  const config = (name) => [".js", ".mjs", ".ts", ".cjs", ".mts"]
    .map((extension) => read(name + ".config" + extension)).join("\n");
  const deps = { ...manifest.dependencies, ...manifest.devDependencies };
  const values = { managerSetup, install, port: 3000 };
  const buildCommand = manager + " run build";
  const startScript = scripts["start:prod"] ? "start:prod" : scripts.start ? "start" : null;
  const runtimeCommand = [manager, "run", startScript];
  if (!["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"].some(has)) {
    warn("No Node.js lockfile found. Commit one for reproducible dependency installs.");
  }
  const serverFramework = ["Express", "NestJS", "Fastify", "Koa", "Hono", "AdonisJS"]
    .some(framework);
  const staticBuild = (out, spa = true) => {
    if (!scripts.build) throw new Error("A package.json build script is required for the static frontend.");
    if (!/^[\w./-]+$/.test(out) || out.startsWith("/") || out.split("/").includes("..")) {
      throw new Error("The detected static output directory must be inside the project.");
    }
    return {
      template: "node-static",
      nginx: spa ? "/index.html" : "=404",
      port: 8080,
      values: { ...values, buildCommand, outputCopy: JSON.stringify(["/app/" + out, "/usr/share/nginx/html"]) },
    };
  };
  let command;
  if (framework("Next.js")) {
    if (/\boutput\s*:\s*["']export["']/.test(config("next"))) return staticBuild("out", false);
    command = /\boutput\s*:\s*["']standalone["']/.test(config("next")) && !manifest.workspaces
      ? ["node", ".next/standalone/server.js"] : ["node", "node_modules/next/dist/bin/next", "start"];
    if (command[1] === ".next/standalone/server.js") {
      values.afterBuild = "RUN cp -R .next/static .next/standalone/.next/static && if [ -d public ]; then cp -R public .next/standalone/public; fi";
    }
  } else if (framework("Nuxt")) {
    if (/^(nuxt|nuxi) generate\b/.test(scripts.build || "")) return staticBuild(".output/public", false);
    command = ["node", ".output/server/index.mjs"];
  } else if (framework("SvelteKit")) {
    if (/adapter-static/.test(config("svelte"))) return staticBuild("build");
    if (/adapter-node/.test(config("svelte"))) command = ["node", "build"];
    else throw new Error("SvelteKit requires adapter-node or adapter-static for this Docker deployment.");
  } else if (framework("Astro")) {
    const astro = config("astro");
    if (/@astrojs\/node/.test(astro) && /mode\s*:\s*["']standalone["']/.test(astro)) {
      command = ["node", "dist/server/entry.mjs"];
    } else if (/\badapter\s*:|\boutput\s*:\s*["'](?:server|hybrid)["']/.test(astro)) {
      throw new Error("Astro server builds require the standalone Node adapter for this Docker deployment.");
    } else return staticBuild("dist", false);
  } else if (!serverFramework && framework("Angular")) {
    const angular = JSON.parse(read("angular.json"));
    const entries = Object.entries(angular.projects || {}).filter(([, app]) => app.projectType === "application");
    const [name, app] = entries.find(([key]) => key === angular.defaultProject) || entries[0] || [];
    if (!app) throw new Error("No Angular application found in angular.json.");
    const build = (app.architect || app.targets)?.build;
    const options = { ...build?.options, ...build?.configurations?.[build?.defaultConfiguration || "production"] };
    if (options.ssr && options.outputMode !== "static") {
      const base = options.outputPath?.base || options.outputPath || ("dist/" + name);
      command = ["node", path.posix.join(base, options.outputPath?.server ?? "server", "server.mjs")];
    } else {
      const base = options.outputPath?.base || options.outputPath || ("dist/" + name);
      return staticBuild(/:application$/.test(build?.builder || "")
        ? path.posix.join(base, options.outputPath?.browser ?? "browser") : base);
    }
  } else if (!serverFramework && !framework("Remix") && !framework("React Router SSR") && framework("Vite")) {
    const vite = config("vite");
    if (/\bssr\s*:/.test(vite) || /(?:^|\s)--ssr(?:\s|$)/.test(scripts.build || "")) {
      if (!startScript) throw new Error("Vite SSR requires a production start script.");
      command = runtimeCommand;
    } else {
      const out = /--outDir(?:=|\s+)["']?([\w./-]+)/.exec(scripts.build || "")?.[1] ||
        /\boutDir\s*:\s*["']([^"']+)["']/.exec(vite)?.[1] || "dist";
      return staticBuild(out);
    }
  } else if (!serverFramework && deps["react-scripts"]) {
    return staticBuild("build");
  } else if (!serverFramework && deps["@vue/cli-service"]) {
    return staticBuild("dist");
  } else if (!serverFramework && framework("Gatsby")) {
    return staticBuild("public", false);
  } else {
    if (["Electron", "React Native", "Expo", "Meteor"].some(framework)) {
      throw new Error("This project needs a custom Dockerfile for a web or server target.");
    }
    const entry = [manifest.main, "server.js", "app.js", "index.js", "server.mjs", "index.mjs", "src/index.js"]
      .find((file) => typeof file === "string" && !file.startsWith("-") && has(file.replace(/^\.\//, "")));
    command = startScript ? runtimeCommand : entry ? [manager === "bun" ? "bun" : "node", entry] : null;
  }
  if (!command) throw new Error("No production start script or JavaScript server entry point found.");
  if (!scripts.build && ["Next.js", "Nuxt", "SvelteKit", "Angular"].some(framework)) {
    throw new Error("A package.json build script is required for this framework.");
  }
  return {
    template: "node", port: values.port,
    values: { ...values, command: JSON.stringify(command),
      build: [scripts.build ? "RUN " + buildCommand : "", values.afterBuild].filter(Boolean).join("\n") },
  };
}

function pythonPlan({ has, files, framework, read }) {
  const app = ["app.py", "main.py", "server.py", "wsgi.py", "asgi.py"].find(has);
  const module = app?.slice(0, -3);
  let port = 8000;
  let command;
  let server;
  let env;
  if (framework("Django") || has("manage.py")) {
    const wsgi = files.find((file) => /(?:^|\/)wsgi\.py$/.test(file));
    const asgi = files.find((file) => /(?:^|\/)asgi\.py$/.test(file));
    const moduleName = (file) => file.slice(0, -3).replaceAll("/", ".");
    if (wsgi) {
      server = "gunicorn";
      command = [server, "--bind", "0.0.0.0:8000", moduleName(wsgi) + ":application"];
    } else if (asgi) {
      server = "uvicorn";
      command = [server, moduleName(asgi) + ":application", "--host", "0.0.0.0", "--port", "8000"];
    }
  } else if (framework("FastAPI") || framework("Starlette") || app === "asgi.py") {
    server = "uvicorn";
    const object = app && /^\s*([A-Za-z_]\w*)\s*(?::[^=]+)?=\s*(?:FastAPI|Starlette)\s*\(/m.exec(read(app))?.[1];
    if (module) command = [server, module + ":" + (object || "app"), "--host", "0.0.0.0", "--port", "8000"];
  } else if (framework("Flask") || framework("Dash") || app === "wsgi.py") {
    server = "gunicorn";
    const source = app ? read(app) : "";
    const object = /^\s*([A-Za-z_]\w*)\s*(?::[^=]+)?=\s*Flask\s*\(/m.exec(source)?.[1];
    const target = object || (framework("Dash") ? "app.server" : /\bdef create_app\s*\(/.test(source) ? "create_app()" : "app");
    if (module) command = [server, "--bind", "0.0.0.0:8000", module + ":" + target];
  } else if (framework("Streamlit") && app) {
    port = 8501;
    command = ["streamlit", "run", app, "--server.address=0.0.0.0", "--server.port=8501"];
  } else if (framework("Gradio") && app) {
    port = 7860;
    env = { GRADIO_SERVER_NAME: "0.0.0.0", GRADIO_SERVER_PORT: "7860" };
    command = ["python", app];
  } else if (app) {
    port = framework("Tornado") ? 8000 : null;
    command = ["python", app];
  }
  if (!command) throw new Error("No Python application entry point found.");
  const requirements = ["requirements-prod.txt", "requirements/production.txt", "requirements.txt"].find(has);
  const install = has("uv.lock") ? [
    "RUN /usr/local/bin/python -m pip install uv",
    "RUN UV_PROJECT_ENVIRONMENT=/opt/venv /usr/local/bin/uv sync --locked --no-dev",
  ] : has("poetry.lock") ? [
    "RUN /usr/local/bin/python -m pip install poetry",
    "RUN /usr/local/bin/poetry install --only main --no-interaction --no-root",
  ] : has("Pipfile") ? [
    "RUN /usr/local/bin/python -m pip install pipenv",
    "RUN /usr/local/bin/pipenv requirements > /tmp/requirements.txt && pip install -r /tmp/requirements.txt",
  ] : requirements ? ["RUN pip install -r " + quote(requirements)] :
    has("pyproject.toml") || has("setup.py") ? ["RUN pip install ."] : [];
  return {
    template: "python", port, env,
    values: { port: port || "", expose: port ? "EXPOSE " + port : "", command: JSON.stringify(command),
      install: install.join("\n"),
      serverInstall: server ? "RUN command -v " + server + " >/dev/null || pip install " + server : "" },
  };
}

function otherPlan(project) {
  const { has, files, framework, read } = project;
  if (has("composer.json") || has("index.php") || has("public/index.php")) {
    const root = has("public/index.php") ? "/public" : "";
    const install = has("composer.json")
      ? "RUN composer install --no-dev --prefer-dist --no-interaction --optimize-autoloader" : "";
    return { template: "php", port: 80, values: { root, install,
      permissions: framework("Laravel") ? "RUN chown -R www-data:www-data storage bootstrap/cache" : "" } };
  }
  if (framework("Spring Boot")) {
    const maven = has("pom.xml");
    const builder = maven ? "FROM maven:3.9-eclipse-temurin-21" : "FROM gradle:8-jdk21";
    const build = maven ? "mvn -B -DskipTests package" :
      (has("gradlew") ? "sh gradlew" : "gradle") + " --no-daemon bootJar";
    const artifact = maven ? "target/*.jar" : "build/libs/*.jar";
    return { template: "java", port: 8080, values: { builder, build, artifact } };
  }
  const csProjects = files.filter((file) => file.endsWith(".csproj"));
  const webProjects = csProjects.filter((file) => read(file).includes("Microsoft.NET.Sdk.Web"));
  const csProject = webProjects.length === 1 ? webProjects[0] : csProjects.length === 1 ? csProjects[0] : null;
  if (csProject) {
    const config = read(csProject);
    const version = /<TargetFramework>net(\d+\.\d+)<\/TargetFramework>/.exec(config)?.[1];
    if (!version) throw new Error("Could not determine the .NET target framework from " + csProject);
    const assembly = /<AssemblyName>([^<]+)<\/AssemblyName>/.exec(config)?.[1] || path.basename(csProject, ".csproj");
    const port = webProjects.length ? 8080 : null;
    return { template: "dotnet", port, values: {
      version, runtime: port ? "aspnet" : "runtime", expose: port ? "EXPOSE 8080" : "",
      publish: JSON.stringify(["dotnet", "publish", csProject, "-c", "Release", "-o", "/out"]),
      command: JSON.stringify(["dotnet", assembly + ".dll"]),
    } };
  }
  if (csProjects.length) throw new Error("Multiple .NET projects found. Add a Dockerfile for the intended application.");
  if (has("go.mod")) {
    const targets = [...new Set(files.filter((file) => /\.go$/.test(file) &&
      /^package\s+main\b/m.test(read(file))).map(path.posix.dirname))];
    const target = targets.includes(".") ? "." : targets.length === 1 ? "./" + targets[0] : null;
    if (!target) throw new Error("Could not select a unique Go main package.");
    return { template: "go", port: 8080, values: { target: quote(target) } };
  }
  if (has("Cargo.toml")) {
    const config = read("Cargo.toml");
    const pkg = /^\[package\][^\S\n]*\r?\n([^[]+)/m.exec(config)?.[1] || "";
    const named = [...config.matchAll(/^\[\[bin\]\][^\S\n]*\r?\n([^[]+)/gm)]
      .map((match) => /^name\s*=\s*["']([\w-]+)["']/m.exec(match[1])?.[1]).filter(Boolean);
    const binary = /^default-run\s*=\s*["']([\w-]+)["']/m.exec(pkg)?.[1] ||
      (named.length === 1 ? named[0] : has("src/main.rs") ? /^name\s*=\s*["']([\w-]+)["']/m.exec(pkg)?.[1] : null);
    if (!binary) throw new Error("Could not select a Rust executable. Set default-run in Cargo.toml.");
    return { template: "rust", port: 8080, values: { binary, locked: has("Cargo.lock") ? "--locked" : "" } };
  }
  if (has("Gemfile")) {
    const rails = framework("Ruby on Rails");
    const rack = has("config.ru");
    const entry = ["app.rb", "main.rb"].find(has);
    const command = rails ? ["bundle", "exec", "rails", "server", "-b", "0.0.0.0"] :
      rack ? ["bundle", "exec", "rackup", "-o", "0.0.0.0", "-p", "3000"] :
      entry ? ["bundle", "exec", "ruby", entry] : null;
    if (!command) throw new Error("No Ruby application entry point found.");
    const port = rails || rack ? 3000 : null;
    return { template: "ruby", port, values: {
      command: JSON.stringify(command), port: port || "", expose: port ? "EXPOSE 3000" : "",
      build: rails && has("app/assets/") ? "RUN SECRET_KEY_BASE_DUMMY=1 bundle exec rails assets:precompile" : "",
    } };
  }
  if (has("pubspec.yaml")) {
    if (has("web/index.html") && /\bsdk:\s*flutter\b/.test(read("pubspec.yaml"))) {
      return { template: "flutter", port: 8080, nginx: "/index.html" };
    }
    const entries = files.filter((file) => /^bin\/[\w.-]+\.dart$/.test(file));
    if (entries.length === 1) return { template: "dart", values: { entry: quote(entries[0]) } };
    throw new Error("No Flutter web target or unique Dart executable found.");
  }
  if (has("pom.xml") || has("build.gradle") || has("build.gradle.kts")) {
    throw new Error("Add a Dockerfile for Java projects without a detected Spring Boot executable JAR.");
  }
  if (has("index.html")) return { template: "static", port: 8080, nginx: "=404" };
  throw new Error("No supported deployment target found. Add a Dockerfile or run the detector in the application directory.");
}

function makePlan(project) {
  const { has, result, framework } = project;
  if (has("Dockerfile")) return { existing: "Dockerfile", port: exposedPort(project.read("Dockerfile")) };
  const hasPythonManifest = ["requirements.txt", "requirements-prod.txt", "requirements/production.txt",
    "pyproject.toml", "setup.py", "Pipfile", "manage.py"].some(has);
  const hasOtherManifest = ["composer.json", "pom.xml", "build.gradle", "build.gradle.kts", "go.mod",
    "Cargo.toml", "Gemfile", "pubspec.yaml"].some(has) || project.files.some((file) => file.endsWith(".csproj"));
  if (has("package.json") && !hasPythonManifest && !hasOtherManifest) return nodePlan(project);
  if (hasPythonManifest || (!hasOtherManifest && result.languages.includes("Python") &&
      !has("package.json") && !has("index.html"))) {
    if (hasOtherManifest) throw new Error("Multiple runtime manifests found. Add a Dockerfile for the intended application.");
    return pythonPlan(project);
  }
  if (has("package.json") && hasOtherManifest) {
    if (!(framework("Laravel") || framework("Symfony") || framework("Ruby on Rails"))) {
      throw new Error("Multiple runtime manifests found. Add a Dockerfile for the intended application.");
    }
    project.warn("Detected frontend tooling alongside a PHP or Rails app. Review the generated Dockerfile for any required asset build.");
  }
  return otherPlan(project);
}

function exposedPort(contents) {
  const lines = [...contents.matchAll(/^\s*EXPOSE\s+(\d+)(?:\/tcp)?(?:\s|$)/gim)];
  const port = Number(lines.at(-1)?.[1]);
  return port >= 1 && port <= 65535 ? port : null;
}

function composeSettings(plan) {
  const settings = [];
  if (plan.port) {
    settings.push("    ports:", "      - " + JSON.stringify(
      "$" + "{APP_BIND:-127.0.0.1}:$" + "{APP_PORT:-" + plan.port + "}:" + plan.port,
    ));
  }
  if (plan.env) {
    settings.push("    environment:", ...Object.entries(plan.env).map(([key, value]) =>
      "      " + key + ": " + JSON.stringify(value)));
  }
  return settings.join("\n");
}

function generate(root, result, files, { buildOnly = false } = {}) {
  const output = { status: "skipped", files: [] };
  const project = {
    files,
    result,
    has: (file) => fs.existsSync(path.join(root, file)),
    read: (file) => {
      try { return fs.readFileSync(path.join(root, file), "utf8"); }
      catch (error) { if (["ENOENT", "EISDIR"].includes(error.code)) return ""; throw error; }
    },
    framework: (name) => result.frameworks.includes(name),
    warn: (message) => result.warnings.push(message),
  };
  const composeFile = "compose.production.yml";
  const write = (name, contents) => {
    fs.writeFileSync(path.join(root, name), contents.trimEnd() + "\n", { flag: "wx" });
    output.files.push(name);
  };
  try {
    const plan = makePlan(project);
    output.template = plan.template || "existing-dockerfile";
    output.port = plan.port || null;
    const rendered = new Map();
    if (!plan.existing) {
      rendered.set(dockerfile, render(plan.template + ".Dockerfile", plan.values || {}));
      const exclusions = [".git", ".github", ".env", ".env.*", "**/.env", "**/.env.*",
        "**/node_modules", ".next", ".nuxt", ".output", "dist", "build", "coverage",
        "**/__pycache__", ".venv", "venv", "vendor", "target", "**/obj",
        ".dart_tool", ".gradle", ...(plan.template === "dotnet" ? ["**/bin"] : []),
        composeFile, dockerfile, dockerfile + ".dockerignore"];
      rendered.set(dockerfile + ".dockerignore", [project.read(".dockerignore").trimEnd(), ...exclusions].filter(Boolean).join("\n"));
      if (plan.nginx) rendered.set(nginxConfig, render("nginx.conf", { fallback: plan.nginx }));
    }
    if (!buildOnly) {
      rendered.set(composeFile, render("compose.yml", {
        dockerfile: JSON.stringify(plan.existing || dockerfile),
        serviceSettings: composeSettings(plan),
      }));
    }
    const existing = [...rendered.keys()].filter(project.has);
    const normalized = (contents) => contents.replace(/\r\n/g, "\n").trimEnd();
    const differs = existing.filter((file) => normalized(project.read(file)) !== normalized(rendered.get(file)));
    if (differs.length) {
      project.warn("Production files already exist and were preserved: " + differs.join(", "));
      return output;
    }
    for (const [name, contents] of rendered) {
      if (!existing.includes(name)) write(name, contents);
    }
    output.status = output.files.length ? "generated" : "unchanged";
    if (!plan.port) project.warn("No application port was inferred. Review Compose port mappings if this application serves traffic.");
  } catch (error) {
    output.status = output.files.length ? "partial" : "skipped";
    project.warn("Production configuration: " + error.message);
  }
  return output;
}

module.exports = { generate };
