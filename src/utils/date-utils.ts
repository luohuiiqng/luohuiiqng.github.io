const blogDate = new Intl.DateTimeFormat("sv-SE", {
	timeZone: "Asia/Shanghai",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
});

export function formatDateToYYYYMMDD(date: Date): string {
	return blogDate.format(date);
}
