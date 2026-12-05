# Kenjitsu

A lightweight **TypeScript**, **Node.js**, **Fastify** API for delivering detailed metadata and sources for anime.

> **Documentation:** [kenjitsu-documentation.vercel.app/docs](https://kenjitsu-documentation.vercel.app/docs)

## Disclaimer

> This project is for **educational purposes only**.
>
> Kenjitsu API is an **unofficial** service and is **not affiliated with any third-party providers**.
>
> The API does **not host, store, or distribute** any media content — all data belongs to its respective owners.

## Quick start

> **Hosting note:** serverless platforms (Vercel, Netlify, Cloudflare Workers) run on shared datacenter IPs that most  sites block. The API will start, but most providers will return errors or no data. Run Kenjitsu on a **VPS with a dedicated IP**, and use a residential proxy or VPN for outbound traffic to avoid IP bans.

### Node.js

```bash
git clone https://github.com/middlegear/kenjitsu.git
cd kenjitsu
npm install
cp .env.example .env
npm run build
npm start
```

### Docker

Prebuilt images are published to the GitHub Container Registry with `latest` (stable) and `nightly` tags.

```bash
# Stable
docker pull ghcr.io/middlegear/kenjitsu:latest
docker run -d -p 3000:3000 --env-file .env ghcr.io/middlegear/kenjitsu:latest

# Nightly
docker pull ghcr.io/middlegear/kenjitsu:nightly
docker run -d -p 3000:3000 --env-file .env ghcr.io/middlegear/kenjitsu:nightly
```

Use the image as a base if you need custom configuration or certificates:

```dockerfile
FROM ghcr.io/middlegear/kenjitsu:latest
```

## Configuration

Everything is configured through environment variables. See [`.env.example`](.env.example).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, especially the rules for adding scrapers.

## License

Released under the [MIT License](LICENSE).