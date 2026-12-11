import compression from "compression";
import express, { type Request, type Response } from "express";
import { createServer, type Server as HttpServer } from "http";
import { stringifiedIdValidator, type MapData, type MapId } from "facilmap-types";
import { createSingleTable, createTable } from "./export/table.js";
import Database from "./database/database";
import { exportGeoJson } from "./export/geojson.js";
import { exportGpx, exportGpxZip } from "./export/gpx.js";
import domainMiddleware from "express-domain-middleware";
import { Readable, Writable } from "stream";
import { pipeline } from "stream/promises";
import { getOembedJson, getOpensearchXml, getPwaManifest, getStaticFrontendMiddleware, renderMap, type RenderMapParams } from "./frontend";
import { getSafeFilename, normalizeMapName, parseMapUrl } from "facilmap-utils";
import { paths } from "facilmap-frontend/build.js";
import config from "./config";
import { exportCsv } from "./export/csv.js";
import * as z from "zod";
import cookieParser from "cookie-parser";
import { getI18n, i18nMiddleware } from "./i18n.js";
import { getNewsAtom } from "./news.js";

function getBaseUrl(req: Request): string {
	return config.baseUrl ?? `${req.protocol}://${req.host}/`;
}

export async function initWebserver(database: Database, port: number, host?: string): Promise<HttpServer> {
	const mapMiddleware = async (req: Request<{ mapId: string }>, res: Response<string>) => {
		const baseUrl = getBaseUrl(req);

		let params: RenderMapParams;
		if(req.params?.mapId) {
			const mapData = await database.maps.getMapDataByAnyId(req.params.mapId);
			if (mapData) {
				params = {
					mapData: {
						searchEngines: mapData.searchEngines,
						name: normalizeMapName(mapData.name),
						description: mapData.description
					},
					isReadOnly: mapData.id === req.params.mapId,
					url: `${baseUrl}${encodeURIComponent(req.params.mapId)}`
				};
			} else {
				res.status(404);
				params = {
					mapData: {
						searchEngines: false,
						name: undefined,
						description: undefined
					},
					isReadOnly: true,
					url: `${baseUrl}${encodeURIComponent(req.params.mapId)}`
				};
			}
		} else {
			params = {
				mapData: undefined,
				isReadOnly: true,
				url: baseUrl
			};
		}

		res.type("html");
		res.setHeader("Referrer-Policy", "origin");
		res.send(await renderMap(params));
	};

	const app = express();

	app.set("trust proxy", config.trustProxy ?? false);

	app.use(domainMiddleware);
	app.use(compression());
	app.use(cookieParser());

	app.use(i18nMiddleware);

	app.get("/", mapMiddleware);

	app.get(`${paths.base}manifest.json`, async (req, res) => {
		res.set("Content-type", "application/manifest+json");
		res.send(await getPwaManifest());
	});

	app.get(`${paths.base}opensearch.xml`, async (req, res) => {
		res.set("Content-type", "application/opensearchdescription+xml");
		res.send(await getOpensearchXml(getBaseUrl(req)));
	});

	app.get(`${paths.base}custom.css`, async (req, res, next) => {
		if (config.customCssFile) {
			res.sendFile(config.customCssFile);
		} else {
			next();
		}
	});

	app.use(`${paths.base}oembed`, async (req, res, next) => {
		const query = z.object({
			url: z.string(),
			maxwidth: z.number().optional(),
			maxheight: z.number().optional(),
			format: z.string().optional()
		}).parse(req.query);

		if (query.format != null && query.format !== "json") {
			res.status(501).send();
			return;
		}

		const baseUrl = getBaseUrl(req);
		let mapData: MapData | undefined;
		if (query.url === baseUrl || `${query.url}/` === baseUrl) {
			mapData = undefined;
		} else {
			const parsed = parseMapUrl(query.url, baseUrl);
			if (parsed) {
				mapData = await database.maps.getMapDataByAnyId(parsed.mapId);
			} else {
				res.status(404).send();
				return;
			}
		}

		res.header("Content-type", "application/json");

		res.send(getOembedJson(baseUrl, mapData, query));
	});

	app.get(`${paths.base}news.atom`, async (req, res) => {
		res.header("Content-type", "application/atom+xml");
		void getNewsAtom(getBaseUrl(req)).pipeTo(Writable.toWeb(res));
	});

	app.use(await getStaticFrontendMiddleware());

	// If no file with this name has been found, we render a map
	app.get("/:mapId", mapMiddleware);

	app.get("/:mapId/gpx", async (req: Request<{ mapId: string }>, res: Response<string>) => {
		const query = z.object({
			useTracks: z.enum(["0", "1"]).default("0"),
			filter: z.string().optional()
		}).parse(req.query);

		const mapData = await database.maps.getMapDataByAnyId(req.params.mapId);

		if(!mapData)
			throw new Error(getI18n().t("webserver.map-not-found-error", { mapId: req.params.mapId }));

		res.set("Content-type", "application/gpx+xml");
		res.attachment(`${getSafeFilename(normalizeMapName(mapData.name))}.gpx`);
		void exportGpx(database, mapData ? mapData.id : req.params.mapId, query.useTracks == "1", query.filter).pipeTo(Writable.toWeb(res));
	});

	app.get("/:mapId/gpx/zip", async (req: Request<{ mapId: string }>, res: Response<string>) => {
		const query = z.object({
			useTracks: z.enum(["0", "1"]).default("0"),
			filter: z.string().optional()
		}).parse(req.query);

		const mapData = await database.maps.getMapDataByAnyId(req.params.mapId);

		if(!mapData)
			throw new Error(getI18n().t("webserver.map-not-found-error", { mapId: req.params.mapId }));

		res.set("Content-type", "application/zip");
		res.attachment(mapData.name.replace(/[\\/:*?"<>|]+/g, '_') + ".zip");
		void exportGpxZip(database, mapData ? mapData.id : req.params.mapId, query.useTracks == "1", query.filter).pipeTo(Writable.toWeb(res));
	});

	app.get("/:mapId/table", async (req: Request<{ mapId: string }>, res: Response<string>) => {
		const query = z.object({
			filter: z.string().optional(),
			hide: z.string().optional()
		}).parse(req.query);
		const baseUrl = getBaseUrl(req);

		res.type("html");
		res.setHeader("Referrer-Policy", "origin");
		void createTable(
			database,
			req.params.mapId,
			query.filter,
			query.hide ? query.hide.split(',') : [],
			`${baseUrl}${encodeURIComponent(req.params.mapId)}/table`
		).pipeTo(Writable.toWeb(res));
	});

	app.get("/:mapId/rawTable/:typeId", async (req: Request<{ mapId: MapId; typeId: string }>, res: Response<string>) => {
		const typeId = stringifiedIdValidator.parse(req.params.typeId);
		const query = z.object({
			filter: z.string().optional(),
			hide: z.string().optional()
		}).parse(req.query);

		res.type("html");
		res.setHeader("Referrer-Policy", "origin");
		void createSingleTable(
			database,
			req.params.mapId,
			typeId,
			query.filter,
			query.hide ? query.hide.split(',') : []
		).pipeTo(Writable.toWeb(res));
	});

	app.get("/:mapId/geojson", async (req: Request<{ mapId: string }>, res: Response<string>) => {
		const query = z.object({
			filter: z.string().optional()
		}).parse(req.query);

		const mapData = await database.maps.getMapData(req.params.mapId);

		if(!mapData)
			throw new Error(getI18n().t("webserver.map-not-found-error", { mapId: req.params.mapId }));

		res.set("Content-type", "application/geo+json");
		res.attachment(mapData.name.replace(/[\\/:*?"<>|]+/g, '_') + ".geojson");

		const result = exportGeoJson(database, req.params.mapId, query.filter);
		await pipeline(Readable.fromWeb(result), res);
	});

	app.get("/:mapId/csv/:typeId", async (req: Request<{ mapId: string; typeId: string }>, res: Response<string>) => {
		const typeId = stringifiedIdValidator.parse(req.params.typeId);
		const query = z.object({
			filter: z.string().optional(),
			hide: z.string().optional()
		}).parse(req.query);

		const mapData = await database.maps.getMapData(req.params.mapId);

		if(!mapData)
			throw new Error(getI18n().t("webserver.map-not-found-error", { mapId: req.params.mapId }));

		res.set("Content-type", "text/csv");
		res.attachment(mapData.name.replace(/[\\/:*?"<>|]+/g, '_') + ".csv");

		const result = exportCsv(
			database,
			req.params.mapId,
			typeId,
			query.filter,
			query.hide ? query.hide.split(',') : []
		);
		await pipeline(Readable.fromWeb(result), res);
	});

	const server = createServer(app);
	await new Promise<void>((resolve) => {
		server.listen({ port, host }, resolve);
	});
	return server;
}
