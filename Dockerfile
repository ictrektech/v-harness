# v-harness container: gateway + one dsh process per user.
#
# Build context is the repository root (see .dockerignore, which keeps the dsh
# monorepo out of the context):
#   docker build -f Dockerfile -t v-harness .
#
# The gateway runs as root because it must spawn each user's dsh process through
# `runuser`. That is the container's only privileged action: every filesystem
# mutation goes through bin/vh-userctl, and the only bytes the gateway reads
# from a user home are the dsh launch URL on that process's stdout.
# Base image is overridable so the build host can pull it from SWR instead of
# Docker Hub; build_image.sh mirrors it once and reuses it afterwards.
ARG BASE_IMAGE=node:24.22.3-bookworm-slim
# ============================================================
# Stage: browser plugins built from this repository
# ============================================================
# A user's dsh profile installs its web bundles from the npm registry, so a
# panel built in this repository would be replaced by the published copy the
# first time a user signs in. The image therefore carries its own build, and
# gateway/plugins.mjs copies it over the profile's copy.
#
# The build happens here so that every build host needs only Docker: the
# toolchain, the dependency install, and the compilation all run inside the
# image, and the same source produces the same plugin on every host. The
# alternative -- building the plugin on the host and copying the result in --
# makes the image depend on the build host's Node toolchain and on whatever
# happened to be in the build directory, so a second host builds a different
# image.
FROM ${BASE_IMAGE} AS plugins

# build:artifacts compiles the native addon, which needs a C compiler.
RUN if [ -n "${APT_MIRROR}" ]; then \
      sed -i "s|deb.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources; \
    fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends build-essential python3 musl-tools \
 && rm -rf /var/lib/apt/lists/*

ARG NPM_REGISTRY=https://registry.npmmirror.com
ARG APT_MIRROR=mirrors.huaweicloud.com

ENV npm_config_registry=${NPM_REGISTRY} COREPACK_NPM_REGISTRY=${NPM_REGISTRY}
WORKDIR /build

# pnpm is pinned to the repository's own version (packageManager in
# package.json) so the dependency tree resolves the same way on every host.
RUN corepack enable

# Manifests first: the dependency install is the slow layer, and it only
# changes when the lockfile does.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
COPY vendor/ vendor/
COPY packages/ packages/
COPY scripts/ scripts/
COPY native/ native/
COPY apps/ apps/
COPY benchmarks/ benchmarks/
COPY website/ website/
COPY python/ python/
COPY tsconfig*.json ./
COPY tsdown.config.ts ./

# The whole workspace is installed. The plugin is a package of this monorepo,
# and its compilation reads declarations that other workspace packages
# produce, so those packages are build-time dependencies of the plugin and the
# install cannot be narrowed to a runtime closure.
RUN pnpm install --frozen-lockfile --ignore-scripts --registry="${NPM_REGISTRY}"

# The client compilation reads generated declarations (the Typert /remote
# artifacts), which the Host side produces from source. Generating them is a
# separate pass that needs no Host bundle, so it runs before the client
# compilation instead of a full Host build.
RUN node --import tsx/esm scripts/generate-typert.ts

# `lib` is gitignored build output and stays out of the build context, so a
# local `tsc`/`build` run on one host cannot invalidate every later layer.
# Rebuild every artifact (code, fonts, CSS, worker entry points) here.
# The image has no git binary and no .git directory. Browser build metadata
# still needs the source commit, so take it from the build argument instead of
# spawning `git rev-parse`. These lines sit after the manifest COPY and the
# dependency install: the commit changes per build, and anything above them
# must stay cacheable across builds.
ARG GIT_COMMIT=0000000
ENV DSH_CLIENT_COMMIT_HASH=${GIT_COMMIT}
RUN pnpm run build:artifacts

# Compile the plugin's project graph, then bundle it. The bundle is the
# browser artifact gateway/plugins.mjs ships into each user's profile.
RUN pnpm exec tsc -b packages/client/ui-knowledge/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-ui-knowledge bundle \
 && mkdir -p /build/plugins/dsh-client-ui-knowledge \
 && cp -R \
      packages/client/ui-knowledge/package.json \
      packages/client/ui-knowledge/lib \
      packages/client/ui-knowledge/locale \
      /build/plugins/dsh-client-ui-knowledge/ \
 && pnpm exec tsc -b packages/client/ui-tool-cards/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-ui-tool-cards bundle \
 && mkdir -p /build/plugins/dsh-client-ui-tool-cards \
 && cp -R \
      packages/client/ui-tool-cards/package.json \
      packages/client/ui-tool-cards/lib \
      packages/client/ui-tool-cards/locale \
      /build/plugins/dsh-client-ui-tool-cards/ \
 && pnpm exec tsc -b packages/client/ui-user-questions/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-ui-user-questions bundle \
 && mkdir -p /build/plugins/dsh-client-ui-user-questions \
 && cp -R \
      packages/client/ui-user-questions/package.json \
      packages/client/ui-user-questions/lib \
      packages/client/ui-user-questions/locale \
      /build/plugins/dsh-client-ui-user-questions/

# The `@` source over the signed-in user's V-Office folder. Unpublished, so no
# profile dependency graph names it: the carrier bundle mounts the row and
# gateway/plugins.mjs creates the profile copy from this payload.
RUN pnpm exec tsc -b packages/client/ui-voffice/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-ui-voffice bundle \
 && mkdir -p /build/plugins/dsh-client-ui-voffice \
 && cp -R \
      packages/client/ui-voffice/package.json \
      packages/client/ui-voffice/lib \
      packages/client/ui-voffice/locale \
      /build/plugins/dsh-client-ui-voffice/

# The `@` source over the VOS application containers the operations tool may
# act on. Same carrier story as ui-voffice: unpublished, mounted by the VOS
# bundle row, copied into each profile from this payload.
RUN pnpm exec tsc -b packages/client/ui-vos-container/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-ui-vos-container bundle \
 && mkdir -p /build/plugins/dsh-client-ui-vos-container \
 && cp -R \
      packages/client/ui-vos-container/package.json \
      packages/client/ui-vos-container/lib \
      packages/client/ui-vos-container/locale \
      /build/plugins/dsh-client-ui-vos-container/

# The locale plugin follows the language VOS publishes (the vos_platform
# bridge and the stamped preferences-locale entry). That support postdates
# the published dsh the runtime stage installs, so the image builds it from
# this repository and gateway/plugins.mjs overlays the profile's copy.
RUN pnpm exec tsc -b packages/client/locale/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-locale bundle \
 && mkdir -p /build/plugins/dsh-client-locale \
 && cp -R packages/client/locale/package.json packages/client/locale/lib /build/plugins/dsh-client-locale/

# Managed VOS model discovery and settings use local Host and Client builds.
# These land in the same /build/plugins tree the runtime stage copies, so the
# overlay loop below finds every package it names.
RUN pnpm exec tsx native/system/scripts/build.ts

RUN pnpm exec tsx scripts/compile-referenced-projects.ts host-libraries \
 && pnpm exec tsc -b packages/client/ui-settings-models/tsconfig.json \
 && pnpm --filter @deepseek-ai/dsh-client-ui-settings-models bundle \
 && pnpm --filter @deepseek-ai/dsh-api-remotes bundle \
 && for spec in \
      client/ui-settings-models:dsh-client-ui-settings-models \
      llm/llm-pi-ai:dsh-llm-pi-ai \
      api/session-controller:dsh-api-session-controller \
      api/remotes:dsh-api-remotes; do \
      source="${spec%:*}"; name="${spec#*:}"; \
      mkdir -p "/build/plugins/$name"; \
      cp -R "packages/$source/package.json" "packages/$source/lib" "/build/plugins/$name/"; \
      if [ -d "packages/$source/locale" ]; then cp -R "packages/$source/locale" "/build/plugins/$name/"; fi; \
    done

# v-harness owns the visible brand in both the shell and dynamic UI plugins.
# Stage every local browser plugin after vendor libraries and client bundles are rebuilt.
ENV DSH_CLIENT_BUILD_PROFILE=official DSH_CLIENT_TITLE=v-harness
RUN pnpm exec tsx scripts/compile-referenced-projects.ts client \
 && pnpm exec tsdown --config-loader native --env.DSH_BUILD_FACE client \
 && pnpm --filter @deepseek-ai/dsh-web-frontend build \
 && for dir in packages/client/*/; do \
      [ -f "$dir/lib/client.js" ] || continue; \
      name=$(basename "$dir"); target="/build/plugins/dsh-client-$name"; \
      mkdir -p "$target"; cp -R "$dir/package.json" "$dir/lib" "$target/"; \
      if [ -d "$dir/locale" ]; then cp -R "$dir/locale" "$target/"; fi; \
    done

# Host-phase packages gain their browser half in the final Client pass.
RUN set -eu; for spec in api/session-controller:dsh-api-session-controller api/remotes:dsh-api-remotes llm/llm-pi-ai:dsh-llm-pi-ai; do \
      source="${spec%:*}"; name="${spec#*:}"; \
      cp -R "packages/$source/lib/." "/build/plugins/$name/lib/"; \
    done

# Carry the fork's Host policy and its matching workspace RPC artifacts.
RUN set -eu; for spec in \
      api/workspace-controller:dsh-api-workspace-controller \
      boot/plugin-manager:dsh-plugin-manager \
      interaction/user-questions:dsh-user-questions \
      interaction/permission-presets:dsh-permission-presets \
      sandbox/sandbox:dsh-sandbox \
      sandbox/sandbox-local:dsh-sandbox-local \
      sandbox/sandbox-policy:dsh-sandbox-policy; do \
      source="${spec%:*}"; name="${spec#*:}"; \
      mkdir -p "/build/plugins/$name"; \
      cp -R "packages/$source/package.json" "packages/$source/lib" "/build/plugins/$name/"; \
    done

# Deploy the CLI and its locked production dependencies from the built workspace.
# Hoisted layout matches the paths used by the gateway and the tenant jail.
FROM plugins AS dsh-runtime
COPY docs/ docs/
COPY gateway/prepare-vos-runtime.ts gateway/prepare-vos-runtime.ts
RUN pnpm exec tsx scripts/stage-dsh-docs.ts \
 && pnpm exec tsx gateway/prepare-vos-runtime.ts \
 && pnpm install --lockfile-only --ignore-scripts --no-frozen-lockfile \
 && pnpm --filter @deepseek-ai/dsh deploy --prod \
      --config.allow-unused-patches=true \
      --config.node-linker=hoisted \
      --config.link-workspace-packages=true \
      --config.hoist-workspace-packages=false \
      --config.pnpmfile=/build/scripts/python-runtime-deploy.pnpmfile.mjs \
      /build/dsh-runtime \
 && node /build/dsh-runtime/lib/bin.js --version

# ============================================================
# Stage: agent-side tool plugins built from this repository
# ============================================================
# The fork's agent-side tool plugins (V-Office, AI-album, Image Studio) are
# unpublished, so a tenant profile assembled from the npm registry neither
# carries their packages nor mounts their rows. This stage builds them the
# way the publish flow does — `tsc -b` walks the project references so the
# dependency closure compiles without manual ordering, and the scoped tsdown
# pass emits the `lib/index.js` entry a hand-copied tsc output lacks — then
# scripts/stage-agent-plugins.ts stages the packages plus their computed
# dependency closure. It inherits the plugins stage to reuse the workspace
# install; a second full install would cost more than the serialized build.
FROM plugins AS agent-plugins
COPY gateway/agent-plugins/ gateway/agent-plugins/

RUN pnpm exec tsc -b $(sed 's|$|/tsconfig.json|' gateway/agent-plugins/plugins.txt) \
 && pnpm exec tsdown --config-loader native --config scripts/agent-plugins.tsdown.config.ts \
 && node --import tsx/esm scripts/stage-agent-plugins.ts \
      --out /build/agent-plugins

# Install the exact registry bundles declared by each Web profile. dsh supplies
# their host peers at runtime; only their ordinary dependencies are staged.
# The connector registers its sidebar row with a label *function*, which the
# surface re-evaluates on every projection, so that one row repaints whenever
# the plugin's store moves — every other plugin registers a string and stays
# still. Turning the entry off is the only lever we own: the package's own
# bundle patch is what sets `true`, so a profile-level override loses to it.
# The replacement is asserted, because a version bump that renames the key must
# fail the build rather than silently bring the row back.
RUN set -eu; \
    mkdir -p /tmp/registry-plugins; \
    specs=$(node -e "const plugins = require('./gateway/agent-plugins/registry-plugins.json'); console.log(Object.entries(plugins).filter(([name]) => name !== 'openmotion-dsh').map(([name, version]) => name + '@' + version).join(' '))"); \
    set -- --no-save --ignore-scripts --legacy-peer-deps $specs; \
    (npm install --prefix /tmp/registry-plugins "$@" || \
      npm install --prefix /tmp/registry-plugins --registry=https://registry.npmjs.org "$@") \
 && cp -R /tmp/registry-plugins/node_modules/. /build/agent-plugins/node_modules/ \
 && rm -rf /tmp/registry-plugins \
 && node -e "const fs = require('node:fs'); const path = '/build/agent-plugins/manifest.json'; const manifest = JSON.parse(fs.readFileSync(path, 'utf8')); manifest.plugins.push(...Object.keys(require('./gateway/agent-plugins/registry-plugins.json'))); fs.writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')" \
 && cp -R gateway/agent-plugins/openmotion /build/agent-plugins/node_modules/openmotion-dsh \
 && node gateway/agent-plugins/set-billion-context-bind.mjs /build/agent-plugins/node_modules/billion-context/dist/agent/dsh-native.js \
 && node gateway/agent-plugins/set-media-desk-runtime.mjs /build/agent-plugins/node_modules/dsh-media-desk/package.json \
 && node gateway/agent-plugins/set-market-default.mjs /build/agent-plugins/node_modules/dshmarket/lib/routes.js \
 && node gateway/agent-plugins/set-im-artifact-dedupe.mjs /build/agent-plugins/node_modules/@xmanrui/dsh-im/lib/index.js \
 && node -e "const fs = require('node:fs'); const path = '/build/agent-plugins/node_modules/dsh-mcp-connector/cordis.patch.yml'; const before = fs.readFileSync(path, 'utf8'); const after = before.replace('showSidebarEntry: true', 'showSidebarEntry: false'); if (after === before) throw new Error('dsh-mcp-connector: showSidebarEntry: true not found; re-check the sidebar patch'); fs.writeFileSync(path, after)"

# ============================================================
# Stage: runtime image
# ============================================================
# The official local OpenMotion application includes source and its built UI.
FROM ${BASE_IMAGE} AS openmotion
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /build/openmotion
RUN npm pack --ignore-scripts --registry="${NPM_REGISTRY}" @openmotion/app@0.2.1 \
 && tar -xzf openmotion-app-0.2.1.tgz \
 && echo "cb890dd00f9de235ce55f264b7af287215fdef656be766adc57b1c2b7c82d894  package/payload/openmotion-application-0.2.1.tar.gz" | sha256sum -c - \
 && mkdir app \
 && tar -xzf package/payload/openmotion-application-0.2.1.tar.gz -C app \
 && cd app \
 && npm ci --omit=dev --ignore-scripts --registry="${NPM_REGISTRY}"
COPY gateway/agent-plugins/prepare-openmotion.mjs /build/prepare-openmotion.mjs
COPY gateway/agent-plugins/openmotion/vos-*.mjs /build/openmotion/app/
RUN node /build/prepare-openmotion.mjs /build/openmotion/app \
 && chmod -R a+rX /build/openmotion/app

FROM ${BASE_IMAGE}

ARG NPM_REGISTRY=https://registry.npmmirror.com
# Build hosts behind a restricted network cannot reach deb.debian.org; the
# mirror is overridable, and an empty value keeps the image's own sources.
ARG APT_MIRROR=mirrors.huaweicloud.com

ENV NODE_ENV=production \
    DATA_ROOT=/data \
    PORT=8080 \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    DSH_BIN=/usr/local/lib/node_modules/@deepseek-ai/dsh/lib/bin.js \
    NPM_CONFIG_REGISTRY=${NPM_REGISTRY} \
    COREPACK_NPM_REGISTRY=${NPM_REGISTRY}

# Build toolchain is a product requirement, not a convenience: plugins that ship
# native modules (node-pty, ssh2, better-sqlite3) run `node-gyp` at install time
# inside the user's own profile. Without gcc/make/python3 every such plugin
# fails, which removes a large part of why dsh is extensible at all.
# Costs roughly 300 MB in the image; it does not slow down users who install
# pure-JS plugins, because nothing is compiled for them.
#
# git is a product requirement for the same reason: a plugin spec may be a git
# address (`pnpm add https://github.com/<owner>/<repo>`), and pnpm resolves one
# with `git ls-remote` before it downloads anything. Without the executable the
# install aborts with ERR_PNPM_GIT_RESOLVE_FAILED ("git ... not found on PATH"),
# which reads like a broken repository rather than a missing image dependency.
# openssh-client covers the `git+ssh://` form of the same specs.
#
# A real browser is a product requirement for the browser-use and computer-use
# plugins: they drive a page, not an HTTP client. Debian's `chromium` installs
# to /usr/bin/chromium and /usr/lib/chromium, and the jail binds /usr read-only
# (bin/vh-jail), so one root-owned copy serves every tenant and a rebuilt image
# updates all of them at once. Only the profile directory is per tenant, which
# is why it belongs under the tenant's own home.
#
# The launch flags are decided by the jail, not by chromium: /dev/shm there is a
# 64 MB per-tenant tmpfs, so `--disable-dev-shm-usage` is required or renderer
# processes die under load. When the zygote sandbox cannot start inside the jail,
# `--no-sandbox` is the fallback -- the jail itself is the confinement boundary.
# CJK fonts ship with it because a page of tofu boxes is not a rendered page for
# the users this deployment serves.
RUN if [ -n "${APT_MIRROR}" ]; then \
      for source in /etc/apt/sources.list /etc/apt/sources.list.d/debian.sources; do \
        if [ -f "$source" ]; then \
          sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" "$source"; \
        fi; \
      done; \
    fi \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      sudo util-linux ca-certificates curl wget \
      build-essential python3 python3-pip python3-venv linux-libc-dev xz-utils \
      postgresql-client redis-tools sqlite3 \
      git gh openssh-client \
      procps iproute2 net-tools iputils-ping netcat-openbsd bind9-dnsutils \
      iptables nftables bubblewrap tini \
      lsof zip pkg-config \
      rsync unzip less jq ripgrep vim-tiny \
      chromium fonts-liberation fonts-noto-cjk \
      docker.io \
 && rm -rf /var/lib/apt/lists/*

# `docker compose` is a CLI plugin: docker.io ships the engine and the `docker`
# CLI but not this binary, and Debian's `docker-compose` package is the retired
# v1 Python tool. The plugin is published only in Docker's own CE repository, so
# it is extracted from that .deb rather than installed: apt would then place
# docker-ce-cli beside the distro's docker.io. /usr/libexec/docker/cli-plugins is
# one of the directories the CLI scans for plugins, and the jail exports /usr.
ARG COMPOSE_VERSION=5.7.0
ARG COMPOSE_MIRROR=https://mirrors.huaweicloud.com/docker-ce
RUN set -eu; \
    arch="$(dpkg --print-architecture)"; \
    deb="docker-compose-plugin_${COMPOSE_VERSION}-1~debian.12~bookworm_${arch}.deb"; \
    curl -fsSL --connect-timeout 10 --max-time 120 -o /tmp/compose.deb "${COMPOSE_MIRROR}/linux/debian/dists/bookworm/pool/stable/${arch}/${deb}"; \
    dpkg-deb -x /tmp/compose.deb /tmp/compose; \
    install -D -m 0755 /tmp/compose/usr/libexec/docker/cli-plugins/docker-compose /usr/libexec/docker/cli-plugins/docker-compose; \
    rm -rf /tmp/compose /tmp/compose.deb

# Ship the workspace's pinned pnpm for profile installs and lockfile refreshes.
COPY --from=dsh-runtime /build/dsh-runtime/ /usr/local/lib/node_modules/@deepseek-ai/dsh/
COPY --from=plugins /build/package.json /tmp/vh-toolchain.json
RUN npm install --global "$(node -p 'require("/tmp/vh-toolchain.json").packageManager')" \
 && ln -s ../lib/node_modules/@deepseek-ai/dsh/lib/bin.js /usr/local/bin/dsh
RUN --network=none expected="$(node -p 'require("/tmp/vh-toolchain.json").packageManager.split("@")[1]')" \
 && test "$(pnpm --version)" = "$expected" \
 && test "$(runuser -u node -- pnpm --version)" = "$expected" \
 && rm /tmp/vh-toolchain.json

# Tool downloads that never change with the source go BEFORE the COPY layers:
# a COPY whose content changed invalidates every later layer, and these two
# downloads (GitLab CLI, apt packages) used to re-run on every gateway edit.
# GitLab CLI for the enabled change-request provider; official pinned release.
# gitlab.com 的 HTTP/2 在本网络下会被限速到几 KB/s 并中途断流（curl exit 18，
# 一次耗时 15 分钟以上），所以强制 HTTP/1.1、包缓存在 BuildKit cache 里断点续传，
# 并让低于 20 KB/s 的传输在 30 秒后断开重试；已有且摘要匹配的包直接复用。
RUN --mount=type=cache,id=vh-glab,target=/var/cache/vh-download \
    set -eu; arch="$(dpkg --print-architecture)"; \
    case "$arch" in \
      amd64) digest=b17f858b8d700f1607f8ec02fe092a455da6a8dd18dac3eb6ccb09db1befd4bf ;; \
      arm64) digest=a529fd254824b0f3f8d2350080c9b46633b67ff3e2b11455836d7a680c498b09 ;; \
      *) exit 1 ;; esac; \
    archive="/var/cache/vh-download/glab_1.133.0_linux_${arch}.tar.gz"; \
    if [ ! -s "$archive" ] || ! echo "$digest  $archive" | sha256sum -c - >/dev/null 2>&1; then \
      curl -fsSL --http1.1 --retry 12 --retry-all-errors --retry-delay 3 \
        --connect-timeout 20 --speed-limit 20480 --speed-time 30 \
        -C - -o "$archive" \
        "https://gitlab.com/gitlab-org/cli/-/releases/v1.133.0/downloads/glab_1.133.0_linux_${arch}.tar.gz" || true; \
    fi; \
    echo "$digest  $archive" | sha256sum -c -; \
    tar -xzf "$archive" -C /tmp bin/glab; \
    install -m 0755 /tmp/bin/glab /usr/local/bin/glab; \
    rm -rf /tmp/bin

COPY gateway/ /opt/v-harness/gateway/
COPY gateway/vos.patch.yml /usr/local/share/v-harness/vos.patch.yml
COPY gateway/voice/ /usr/local/share/vh-voice/
COPY bin/install-mnemon.sh /tmp/install-mnemon.sh
ARG SKILL_PYPI_INDEX=https://mirrors.huaweicloud.com/repository/pypi/simple
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3-pil python3-openpyxl libreoffice-impress poppler-utils \
 && rm -rf /var/lib/apt/lists/* \
 && /bin/sh /tmp/install-mnemon.sh \
 && rm /tmp/install-mnemon.sh \
 && python3 -m venv /usr/local/share/vh-pptx-designer \
 && /usr/local/share/vh-pptx-designer/bin/pip install --no-cache-dir \
      --index-url "${SKILL_PYPI_INDEX}" --extra-index-url https://pypi.org/simple 'pptx-designer[images,ai-images]==1.0.0b11'
COPY bin/ /opt/v-harness/bin/
# The gateway exposes these skill files read-only in each tenant's jail.
COPY skills/ /opt/v-harness/skills/
# Browser plugins built from this repository. A user's dsh profile installs its
# web bundles from the registry, so gateway/plugins.mjs copies each of these
# over the published copy right after dsh finishes installing the profile.
COPY --from=plugins /build/plugins/ /opt/v-harness/plugins/
# The payload directory is the list: every browser package the image built
# replaces its published counterpart. A hand-maintained name list drifted from
# the source tree once and shipped the old attachment editor, so a plugin now
# only has to be built above to reach the shared installation.
RUN set -eu; for source in /opt/v-harness/plugins/*/; do \
      name=$(basename "$source"); \
      target="/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/$name"; \
      if [ ! -f "$target/package.json" ]; then \
        echo "plugin $name has no shared installation copy"; \
        continue; \
      fi; \
      cp -R "$source/lib/." "$target/lib/"; \
      if [ -d "$source/locale" ]; then cp -R "$source/locale/." "$target/locale/"; fi; \
    done

# The boot server reads the frontend from the shared installation.
COPY --from=plugins /build/apps/web/dist/ /usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/

# Agent-side tool plugins plus their carrier bundle (manifest.json lists the
# plugins); gateway/plugins.mjs copies them into each tenant profile and
# mounts the carrier before dsh starts.
COPY --from=agent-plugins /build/agent-plugins/ /opt/v-harness/agent-plugins/
# Per-package stamps the gateway compares against each tenant's sync ledger,
# so a launch reads one manifest instead of stat-walking both payload trees.
RUN node /opt/v-harness/gateway/plugin-stamps.mjs \
      /opt/v-harness/plugins /opt/v-harness/agent-plugins /opt/v-harness/plugin-stamps.json
COPY --from=openmotion /build/openmotion/app/ /usr/local/share/vh-openmotion/

RUN chmod 0755 /opt/v-harness/bin/vh-userctl /opt/v-harness/bin/vh-file /opt/v-harness/bin/vh-jail \
      /opt/v-harness/bin/vh-file-impl.mjs /opt/v-harness/bin/vh-service.mjs /opt/v-harness/bin/entrypoint /opt/v-harness/bin/sandbox-probe.mjs /opt/v-harness/bin/vh-supervisor.sh \
 && chmod 0755 /opt/v-harness/skills/voffice/scripts/voffice.mjs /opt/v-harness/skills/album/scripts/album.mjs /opt/v-harness/skills/weknora/scripts/weknora.mjs \
 # The tenant CLI must be on the jail PATH; /usr is bound read-only into every
 # jail, so /usr/local/bin is the one location that needs no jail change.
 && install -m 0755 /opt/v-harness/bin/vh-service.mjs /usr/local/bin/vh-service \
 && chown -R root:root /opt/v-harness/bin \
 && printf 'root ALL=(root) NOPASSWD: /opt/v-harness/bin/vh-userctl, /opt/v-harness/bin/vh-file\n' > /etc/sudoers.d/vh \
 && chmod 0440 /etc/sudoers.d/vh

# Registry mirrors are used while building. Start the image with official npm settings.
RUN npm config delete registry
ENV NPM_CONFIG_REGISTRY=https://registry.npmjs.org/ \
    COREPACK_NPM_REGISTRY=https://registry.npmjs.org/

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/__vh/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/opt/v-harness/bin/entrypoint"]
