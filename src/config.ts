import type {
	ExpressiveCodeConfig,
	LicenseConfig,
	NavBarConfig,
	ProfileConfig,
	SiteConfig,
} from "./types/config";
import { LinkPreset } from "./types/config";

export const profileConfig: ProfileConfig = {
	avatar: "/images/lotus-portrait.webp",
	name: "行远集",
	bio: "写程序，也写生活。记下项目里的取舍、读过的书和走过的路。",
	links: [],
};

export const siteLogo = profileConfig.avatar || "/images/lotus-portrait.webp";

export const siteConfig: SiteConfig = {
	title: "行远集",
	subtitle: "技术笔记与生活随笔",
	lang: "zh_CN",
	themeColor: {
		hue: 168,
		fixed: false,
	},
	banner: {
		enable: true,
		src: "/images/lotus-rain.webp",
		alt: "荷塘落雨，栗发女孩在一片大荷叶下避雨",
		position: "52% 46%",
		slides: [
			{
				src: "/images/spring-letter.webp",
				alt: "樱花随风飘落，女孩捧着一封信回眸",
				position: "54% 42%",
			},
			{
				src: "/images/starry-water.webp",
				alt: "星光映在湖面，女孩望着眼前的萤火虫",
				position: "36% 39%",
			},
		],
		credit: { enable: false, text: "", url: "" },
	},
	toc: {
		enable: true,
		depth: 2,
	},
	favicon: [{ src: siteLogo }],
};

export const navBarConfig: NavBarConfig = {
	links: [LinkPreset.Home, LinkPreset.Series, LinkPreset.Archive, LinkPreset.About],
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
