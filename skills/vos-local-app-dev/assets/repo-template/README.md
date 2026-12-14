# Local VOS app template

English | [中文](README.zh.md)

This repository builds its image locally with Gitea Actions and packages it as a VOS offline installer. It does not push a remote image, write to Feishu, or publish to the app store.

## Layout

- `Dockerfile`: build entry for the app image.
- `index.html`: sample static page; replace as needed.
- `ictrek.app/src/manifest.yml`: app id, profile, and assets declaration.
- `ictrek.app/src/docker-compose.yml`: services defined per profile.
- `ictrek.app/src/configs.yml`: configuration collected at install time.
- `ictrek.app/src/routers.yml`: VOS frontend entry.
- `ictrek.app/scripts/package-local.sh`: build and package.
- `.gitea/workflows/local-build.yml`: automatic build on push.

## Getting started

1. Replace `com.example.myapp` with your app id.
2. Replace `myapp` with your app name.
3. Put a 256×256 RGBA `icon.png` in `ictrek.app/src/`.
4. Edit `Dockerfile` as needed.
5. Commit and push.

## Build

Build locally:

```bash
bash ictrek.app/scripts/package-local.sh
```

The output is `dist/<name>-<version>-<arch>.tar` (an outer archive containing `app.tar.gz` and images under `assets/<arch>/`).

## Install

Pass the outer archive `dist/<name>-<version>-<arch>.tar` to the local install command; `dist/app.tar.gz` is the inner package and the installer rejects it. See the `vos-local-app-dev` skill in v-harness for the install entry.

## Notes

- The `image` tag in `docker-compose.yml` must match the assets archive tag in `manifest.yml`.
- Local images use the `local/<app>` prefix to avoid colliding with remote repositories.
- Keep data under `${VOS_APP_STORAGE_PATH}` across uninstall or upgrade.
