import { describe, expect, test } from "bun:test";
import {
  dockerImage,
  manifestKind,
  mergeFindings,
  MANIFEST_LIMITS,
  parseManifest,
  selectManifests,
} from "./usage-manifests";

const pk = (path: string, text: string) =>
  parseManifest(path, text).map((f) => `${f.ecosystem}:${f.package}@${f.version ?? "-"}`);

describe("manifest detection", () => {
  test("recognises every supported manifest and skips vendored folders", () => {
    expect(manifestKind("package.json")).toBe("package.json");
    expect(manifestKind("apps/web/package.json")).toBe("package.json");
    expect(manifestKind("node_modules/react/package.json")).toBeNull();
    expect(manifestKind("a/vendor/x/go.mod")).toBeNull();
    expect(manifestKind("svc/pom.xml")).toBe("pom.xml");
    expect(manifestKind("build.gradle.kts")).toBe("gradle");
    expect(manifestKind("requirements.txt")).toBe("requirements");
    expect(manifestKind("requirements-dev.txt")).toBe("requirements");
    expect(manifestKind("pyproject.toml")).toBe("pyproject");
    expect(manifestKind("go.mod")).toBe("go.mod");
    expect(manifestKind("Dockerfile")).toBe("dockerfile");
    expect(manifestKind("docker/Dockerfile.prod")).toBe("dockerfile");
    expect(manifestKind("api.dockerfile")).toBe("dockerfile");
    expect(manifestKind("src/Api/Api.csproj")).toBe("csproj");
    expect(manifestKind("README.md")).toBeNull();
    expect(manifestKind("x".repeat(400) + "/package.json")).toBeNull();
  });
  test("shallowest manifests first, capped", () => {
    const picked = selectManifests(
      ["b/c/package.json", "README.md", "package.json", "a/go.mod", "Dockerfile"],
      3,
    );
    expect(picked).toEqual(["Dockerfile", "package.json", "a/go.mod"]);
  });
});

describe("parsers", () => {
  test("package.json: all dependency groups, lower-cased, invalid names dropped", () => {
    const text = JSON.stringify({
      dependencies: { React: "^19.0.0", "@tanstack/react-query": "5.1.0" },
      devDependencies: { typescript: "5.6.0", "bad name": "1" },
      peerDependencies: { "react-dom": "*" },
    });
    expect(pk("package.json", text)).toEqual([
      "npm:react@^19.0.0",
      "npm:@tanstack/react-query@5.1.0",
      "npm:typescript@5.6.0",
      "npm:react-dom@*",
    ]);
    expect(pk("package.json", "{not json")).toEqual([]);
    expect(pk("package.json", "[]")).toEqual([]);
  });
  test("pom.xml: parent and dependencies, comments ignored, property versions dropped", () => {
    const pom = `<project>
      <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.3.0</version></parent>
      <!-- <dependency><groupId>x</groupId><artifactId>commented</artifactId></dependency> -->
      <dependencies>
        <dependency>
          <groupId>org.postgresql</groupId>
          <artifactId>postgresql</artifactId>
          <version>\${pg.version}</version>
        </dependency>
      </dependencies></project>`;
    expect(pk("pom.xml", pom)).toEqual([
      "maven:org.springframework.boot:spring-boot-starter-parent@3.3.0",
      "maven:org.postgresql:postgresql@-",
    ]);
  });
  test("gradle: Groovy and Kotlin DSL dependencies and plugin ids", () => {
    const g = `plugins {
        id 'org.springframework.boot' version '3.3.0'
        id("io.spring.dependency-management")
      }
      dependencies {
        implementation 'com.fasterxml.jackson.core:jackson-databind:2.17.0'
        testImplementation("org.junit.jupiter:junit-jupiter:5.10.2")
        implementation(platform("software.amazon.awssdk:bom:2.25.0"))
        // implementation 'commented:out:1.0'
      }`;
    expect(pk("build.gradle", g)).toEqual([
      "maven:com.fasterxml.jackson.core:jackson-databind@2.17.0",
      "maven:org.junit.jupiter:junit-jupiter@5.10.2",
      "maven:software.amazon.awssdk:bom@2.25.0",
      "gradle:org.springframework.boot@3.3.0",
      "gradle:io.spring.dependency-management@-",
    ]);
  });
  test("requirements.txt: specifiers, extras, markers, options and URLs", () => {
    const r = [
      "# comment",
      "Django[argon2]>=4.2,<5 ; python_version > '3.8'",
      "requests==2.32.0  # pinned",
      "-r base.txt",
      "--index-url https://example.invalid/simple",
      "git+https://example.invalid/x.git",
      "Flask_Login",
      "pkg @ https://example.invalid/pkg.whl",
    ].join("\n");
    expect(pk("requirements.txt", r)).toEqual([
      "pypi:django@>=4.2,<5",
      "pypi:requests@==2.32.0",
      "pypi:flask-login@-",
      "pypi:pkg@-",
    ]);
  });
  test("pyproject.toml: PEP 621 arrays and Poetry tables", () => {
    const t = `[build-system]
requires = ["setuptools>=61"]
[project]
name = "x"
dependencies = [
  "fastapi>=0.110",
  "pydantic[email]~=2.6",
]
[project.optional-dependencies]
dev = ["pytest>=8", "ruff"]
[tool.poetry.dependencies]
python = "^3.11"
SQLAlchemy = "^2.0"
celery = { version = "^5.3", extras = ["redis"] }
[tool.poetry.group.dev.dependencies]
black = "^24.0"`;
    expect(pk("pyproject.toml", t)).toEqual([
      "pypi:fastapi@>=0.110",
      "pypi:pydantic@~=2.6",
      "pypi:pytest@>=8",
      "pypi:ruff@-",
      "pypi:sqlalchemy@^2.0",
      "pypi:celery@^5.3",
      "pypi:black@^24.0",
    ]);
  });
  test("go.mod: single-line and block requires", () => {
    const g = `module example.com/x
go 1.22
require github.com/gin-gonic/gin v1.10.0
require (
  github.com/jackc/pgx/v5 v5.6.0 // indirect
  golang.org/x/sync v0.7.0
)`;
    expect(pk("go.mod", g)).toEqual([
      "go:github.com/gin-gonic/gin@v1.10.0",
      "go:github.com/jackc/pgx/v5@v5.6.0",
      "go:golang.org/x/sync@v0.7.0",
    ]);
  });
  test("Dockerfile: base images, stages, platform flags, ARG images and scratch", () => {
    const d = `ARG BASE=node:22
FROM --platform=linux/amd64 docker.io/library/node:22-alpine AS build
FROM build AS test
FROM \${BASE}
FROM mcr.microsoft.com/dotnet/aspnet:8.0
FROM postgres@sha256:abc
FROM scratch`;
    expect(pk("Dockerfile", d)).toEqual([
      "docker:node@22-alpine",
      "docker:mcr.microsoft.com/dotnet/aspnet@8.0",
      "docker:postgres@sha256:abc",
    ]);
    expect(dockerImage("localhost:5000/team/app")).toEqual({
      package: "localhost:5000/team/app",
      version: null,
    });
  });
  test("csproj: attribute and element versions", () => {
    const c = `<Project Sdk="Microsoft.NET.Sdk.Web">
  <ItemGroup>
    <PackageReference Include="Serilog.AspNetCore" Version="8.0.1" />
    <PackageReference Include="Npgsql">
      <Version>8.0.3</Version>
    </PackageReference>
  </ItemGroup></Project>`;
    expect(pk("Api.csproj", c)).toEqual(["nuget:serilog.aspnetcore@8.0.1", "nuget:npgsql@8.0.3"]);
  });
  test("oversized and unknown files yield nothing", () => {
    expect(pk("README.md", "react")).toEqual([]);
    expect(pk("package.json", " ".repeat(MANIFEST_LIMITS.fileBytes + 1))).toEqual([]);
  });
});

describe("merging", () => {
  test("de-duplicates per manifest and caps the total", () => {
    const one = parseManifest("package.json", JSON.stringify({ dependencies: { a: "1" } }));
    const many = Array.from({ length: MANIFEST_LIMITS.findingsPerRepo + 5 }, (_, i) => ({
      ecosystem: "npm" as const,
      package: `p${i}`,
      version: null,
      manifest: "x/package.json",
    }));
    expect(mergeFindings([one, one]).findings).toHaveLength(1);
    const big = mergeFindings([many]);
    expect(big.findings).toHaveLength(MANIFEST_LIMITS.findingsPerRepo);
    expect(big.truncated).toBe(true);
  });
});
