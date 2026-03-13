# influxdb-mcp-readonly

MCP server de solo lectura para InfluxDB (Flux query API).

## Tools
- `health_check()`
- `query_flux(flux, row_limit?)`
- `last_points(measurement, minutes?, bucket?, row_limit?)`

## Seguridad
- Bloquea patrones de escritura/peligrosos en Flux (`to()`, `delete`, `drop`, etc.)
- Timeout por query (`QUERY_TIMEOUT_MS`)
- Límite de filas (`MAX_ROWS`)

## Variables de entorno
Copia `.env.example` a `.env`.

Requeridas:
- `INFLUX_URL`
- `INFLUX_TOKEN` (idealmente token con permisos read-only)
- `INFLUX_ORG`

Opcional:
- `INFLUX_DEFAULT_BUCKET`
- `QUERY_TIMEOUT_MS`
- `MAX_ROWS`

## Ejecutar
```bash
npm install
npm run start
```

## Ejemplo mcporter.json
```json
{
  "mcpServers": {
    "influxdb": {
      "command": "node",
      "args": ["/home/node/.openclaw/workspace/influxdb-mcp-readonly/src/server.js"],
      "env": {
        "INFLUX_URL": "http://192.168.1.128:8086",
        "INFLUX_TOKEN": "...",
        "INFLUX_ORG": "home",
        "INFLUX_DEFAULT_BUCKET": "homeassistant",
        "QUERY_TIMEOUT_MS": "15000",
        "MAX_ROWS": "1000"
      }
    }
  }
}
```
