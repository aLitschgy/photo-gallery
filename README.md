PhotoGallery is a simple web application to display a public gallery of photos. It allows users to upload images and view them in a responsive gallery format.

The admin interface provides an easy way to manage photos, including uploading, reordering, and tagging. The gallery is built with SvelteKit.

## Features

- Upload photos via a simple admin interface (/admin)
- Responsive gallery display with justified layout
- PhotoSwipe lightbox for viewing images, with an optional description and the photo license shown in a caption
- Per-photo license (Creative Commons, public domain or all rights reserved; CC BY-NC-SA 4.0 by default)
- Drag & drop reordering of photos
- Automatic thumbnail generation for faster loading

## Deployment

### Docker

```bash
docker run -d -p 3000:3000 -v ./gallery-data:/app/gallery-data --name photo-gallery -e PASSWORD=mypassword -e SESSION_SECRET=mysecret alitschgy/photo-gallery:latest
```

### Docker Compose

`compose.yml`

```yaml
services:
  photo-gallery:
    build: .
    ports:
      - "3000:3000"
    environment:
      - PASSWORD=${PASSWORD:-mypassword}
      - SESSION_SECRET=${SESSION_SECRET:-supersecret}
      # Optional:
      - TRUST_PROXY=0 # Set to 1 if behind a reverse proxy
      - BODY_SIZE_LIMIT=52428800 # 50 MB upload limit
    volumes:
      - ./gallery-data:/app/gallery-data
    restart: unless-stopped
```

## Development

```bash
npm install
npm run dev
```

### Tests

```bash
npm run test:run                    # unit tests (Vitest)
npm run build && npm run test:e2e   # end-to-end tests (Playwright, against the production build)
```

The first time, install the browser with `npx playwright install chromium`.
E2E tests run in an isolated `e2e/.tmp/` folder and never touch `gallery-data/`.

CI (`.github/workflows/ci.yml`) runs both suites on every pull request, then builds the
Docker image and smoke-tests it (`e2e/docker-smoke.sh`). Dependencies are kept up to date by
[Renovate](https://docs.renovatebot.com/) (`renovate.json`).
