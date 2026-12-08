import config from "../config.js";
import type { Point } from "facilmap-types";
import type { RawRouteInfo } from "./routing.js";
import { createHash } from "node:crypto";
import type { FeatureCollection, LineString } from "geojson";

const ROUTING_URL = `https://brouter.de/brouter`;
const CACHE_LIMIT = 1000;

const profileIdCache = new Map<string, string>();

async function getProfile(profileCode: string): Promise<string> {
	const checksum = createHash("sha256").update(profileCode, "utf8").digest("base64");
	const result = profileIdCache.get(checksum);
	if (result) {
		return result;
	}

	const profile = await fetch(`${ROUTING_URL}/profile`, {
		method: "POST",
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"User-Agent": config.userAgent
		},
		body: profileCode
	}).then((res) => res.json()) as { profileid: string };

	profileIdCache.set(checksum, profile.profileid);

	while (profileIdCache.size > CACHE_LIMIT) {
		profileIdCache.delete(profileIdCache.keys().next().value!);
	}

	return profile.profileid
}

export async function calculateBRouterRoute(points: Point[], profileCode: string): Promise<RawRouteInfo> {
	const profileId = await getProfile(profileCode);

	const result = await fetch(`${ROUTING_URL}?${new URLSearchParams({
		lonlats: points.map((p) => `${p.lon},${p.lat}`).join("|"),
		profile: profileId,
		alternativeidx: "0",
		timode: "0",
		format: "geojson"
	})}`, {
		headers: {
			"User-Agent": config.userAgent
		}
	}).then((res) => res.json()) as FeatureCollection<LineString, Record<"track-length" | "filtered ascend" | "total-time", string>>;

	return {
		trackPoints: result.features[0].geometry.coordinates.map((it: any) => ({ lat: it[1], lon: it[0], ele: it[2] })),
		distance: Number(result.features[0].properties["track-length"]) / 1000,
		time: Number(result.features[0].properties["total-time"]),
		ascent: Number(result.features[0].properties["filtered ascend"])
	};
}
