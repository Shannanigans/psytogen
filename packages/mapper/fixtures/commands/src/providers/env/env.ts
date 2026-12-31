export const DUMP_URL = Config.String("DUMP_URL");
export const TOKEN = Config.String("TOKEN");
export const REPORT_DIR = Config.String("REPORT_DIR");

export function token() {
	process.env.NODE_ENV;
	return TOKEN;
}
