/**
 * Filters games that have been played (playtime > 0)
 * @param games - Array of owned games
 * @returns Filtered array of games with playtime
 */
export const filterPlayedGames = (games: OwnedGame[]): OwnedGame[] => {
	return games.filter((game) => game.playtime_forever > 0);
};

/**
 * Sorts games by playtime in descending order (most played first)
 * @param games - Array of owned games
 * @returns Sorted array of games
 */
export const sortByPlaytime = (games: OwnedGame[]): OwnedGame[] => {
	return [...games].toSorted((a, b) => b.playtime_forever - a.playtime_forever);
};

/**
 * Processes raw game data: filters and sorts by playtime
 * @param games - Array of owned games
 * @returns Processed array of games
 */
export const processGames = (games: OwnedGame[]): OwnedGame[] => {
	const filtered = filterPlayedGames(games);
	return sortByPlaytime(filtered);
};

/**
 * Steam-related constants
 */
export const STEAM = {
	/**
	 * Conversion factor for playtime (minutes to hours)
	 */
	MINUTES_PER_HOUR: 60,

	/**
	 * Steam Store base URL for game pages
	 */
	STORE_URL: "https://store.steampowered.com/app/",

	/**
	 * Steam CDN base URL for store artwork.
	 * The host must be listed in `image.domains` in astro.config.mjs.
	 */
	CDN_URL: "https://shared.fastly.steamstatic.com/store_item_assets/",
} as const;

/**
 * Builds the artwork URL of a game.
 * Newer games keep artwork under a hashed path, which the update workflow stores in `capsule`.
 * @param game - Owned game
 * @returns Absolute URL of the 231x87 capsule
 */
export const capsuleUrl = ({ appid, capsule }: OwnedGame): string =>
	`${STEAM.CDN_URL}${capsule ?? `steam/apps/${appid}/capsule_231x87.jpg`}`;

/**
 * Checks artwork before it is handed to Astro, whose build fails if a remote image is missing.
 * @param url - Artwork URL
 * @returns Whether the URL serves an image
 */
export const isImageAvailable = async (url: string): Promise<boolean> => {
	try {
		const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
		return res.ok && (res.headers.get("content-type") ?? "").startsWith("image/");
	} catch {
		return false;
	}
};

/**
 * Steam API type definitions
 */

export interface OwnedGame {
	appid: number;
	name: string;
	playtime_forever: number;
	/** Artwork path below `STEAM.CDN_URL`, set for the most played games only */
	capsule?: string;
}

export interface OwnedGamesResponse {
	game_count: number;
	games: OwnedGame[];
}
