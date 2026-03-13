import { InfluxDB } from "@influxdata/influxdb-client";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const INFLUX_URL = process.env.INFLUX_URL;
const INFLUX_TOKEN = process.env.INFLUX_TOKEN;
const INFLUX_ORG = process.env.INFLUX_ORG;
const INFLUX_DEFAULT_BUCKET = process.env.INFLUX_DEFAULT_BUCKET || "";
const QUERY_TIMEOUT_MS = Number(process.env.QUERY_TIMEOUT_MS || 15000);
const MAX_ROWS = Number(process.env.MAX_ROWS || 1000);

if (!INFLUX_URL || !INFLUX_TOKEN || !INFLUX_ORG) {
  console.error("Missing required env vars: INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG");
}

let queryApi;

function getQueryApi() {
  if (!INFLUX_URL || !INFLUX_TOKEN || !INFLUX_ORG) {
    throw new Error("Config incompleta: INFLUX_URL, INFLUX_TOKEN e INFLUX_ORG son obligatorios");
  }
  if (!queryApi) {
    const influx = new InfluxDB({ url: INFLUX_URL, token: INFLUX_TOKEN });
    queryApi = influx.getQueryApi(INFLUX_ORG);
  }
  return queryApi;
}

const FORBIDDEN = [
  /\|>\s*to\s*\(/i,
  /\bdelete\b/i,
  /\bdrop\b/i,
  /\bcreate\b/i,
  /\bwrite\b/i,
  /\btask\b/i,
  /\bhttp\./i,
  /\bsql\./i,
];

function guardFlux(flux) {
  const q = (flux || "").trim();
  if (!q) throw new Error("Flux query vacía");
  for (const rule of FORBIDDEN) {
    if (rule.test(q)) throw new Error(`Query bloqueada por seguridad: ${rule}`);
  }
  return q;
}

function withTimeout(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
    promise
      .then((v) => {
        clearTimeout(t);
        resolve(v);
      })
      .catch((e) => {
        clearTimeout(t);
        reject(e);
      });
  });
}

async function runFlux(flux, rowLimit = MAX_ROWS) {
  const safeFlux = guardFlux(flux);
  const max = Math.max(1, Math.min(Number(rowLimit) || MAX_ROWS, MAX_ROWS));
  const t0 = Date.now();

  const rows = [];
  await withTimeout(
    new Promise((resolve, reject) => {
      getQueryApi().queryRows(safeFlux, {
        next: (row, tableMeta) => {
          if (rows.length < max) rows.push(tableMeta.toObject(row));
        },
        error: (err) => reject(err),
        complete: () => resolve(),
      });
    }),
    QUERY_TIMEOUT_MS
  );

  return {
    returnedRows: rows.length,
    elapsedMs: Date.now() - t0,
    truncated: rows.length >= max,
    rows,
  };
}

function ok(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function fail(err) {
  return {
    content: [{ type: "text", text: JSON.stringify({ error: String(err?.message || err) }, null, 2) }],
    isError: true,
  };
}

const server = new McpServer({ name: "influxdb-mcp-readonly", version: "0.1.0" });

server.tool("health_check", "Verifica conexión a InfluxDB", {}, async () => {
  try {
    const rs = await runFlux('buckets() |> keep(columns:["name"]) |> limit(n:5)', 5);
    return ok({ status: "ok", org: INFLUX_ORG, ...rs });
  } catch (err) {
    return fail(err);
  }
});

server.tool(
  "query_flux",
  "Ejecuta Flux en modo solo lectura",
  {
    flux: z.string(),
    row_limit: z.number().int().min(1).max(MAX_ROWS).optional(),
  },
  async ({ flux, row_limit }) => {
    try {
      const rs = await runFlux(flux, row_limit || MAX_ROWS);
      return ok(rs);
    } catch (err) {
      return fail(err);
    }
  }
);

server.tool(
  "last_points",
  "Últimos puntos de una medición",
  {
    measurement: z.string(),
    minutes: z.number().int().min(1).max(60 * 24).optional(),
    bucket: z.string().optional(),
    row_limit: z.number().int().min(1).max(MAX_ROWS).optional(),
  },
  async ({ measurement, minutes = 60, bucket, row_limit }) => {
    try {
      const b = bucket || INFLUX_DEFAULT_BUCKET;
      if (!b) throw new Error("Falta bucket (pásalo o define INFLUX_DEFAULT_BUCKET)");
      const flux = `
from(bucket: "${b}")
  |> range(start: -${minutes}m)
  |> filter(fn: (r) => r._measurement == "${measurement}")
  |> sort(columns:["_time"], desc:true)
  |> limit(n:${Math.max(1, Math.min(row_limit || 100, MAX_ROWS))})
`;
      const rs = await runFlux(flux, row_limit || 100);
      return ok(rs);
    } catch (err) {
      return fail(err);
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
