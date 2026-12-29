import type {
	ExpressiveCodeConfig,
	LicenseConfig,
	NavBarConfig,
	ProfileConfig,
	SiteConfig,
} from "./types/config";
import { LinkPreset } from "./types/config";

export const siteConfig: SiteConfig = {
	title: "页边集",
	subtitle: "技术笔记与生活随笔",
	lang: "zh_CN",
	themeColor: {
		hue: 168,
		fixed: false,
	},
	banner: {
		enable: false,
		src: "/images/lake.svg",
		position: "center",
		credit: { enable: false, text: "", url: "" },
	},
	toc: {
		enable: true,
		depth: 2,
	},
	favicon: [{ src: "/favicon/book.svg", sizes: "any" }],
};

export const navBarConfig: NavBarConfig = {
	links: [LinkPreset.Home, LinkPreset.Archive, LinkPreset.About],
};

export const profileConfig: ProfileConfig = {
	avatar: "/images/lake.svg",
	name: "页边集",
	bio: "写程序，也写生活。记下项目里的取舍、读过的书和走过的路。",
	links: [],
};

// 等作者选定文章许可后再显示。模板的 MIT 许可单独保留在 LICENSE。
export const licenseConfig: LicenseConfig = {
	enable: false,
	name: "",
	url: "",
};

export const expressiveCodeConfig: ExpressiveCodeConfig = {
	theme: "github-dark",
};
