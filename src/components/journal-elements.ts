// Swup keeps the shell on navigation. Register controls once, including on
// direct visits to an article, so elements inserted later also become interactive.
class JournalFeed extends HTMLElement {
    connectedCallback() {
        const modes=this.querySelectorAll<HTMLButtonElement>("[data-layout]");
        const filters=this.querySelectorAll<HTMLButtonElement>("button[data-category]");
        const posts=this.querySelectorAll<HTMLElement>("[data-story]");
        const setView=(value:string)=>{
            this.dataset.mode=value;
            modes.forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.layout===value)));
        }
        setView(localStorage.getItem("journal-layout")==="list"?"list":"grid");
        modes.forEach(btn=>btn.onclick=()=>{
            const view=btn.dataset.layout || "grid";
            setView(view);
            localStorage.setItem("journal-layout",view);
        });
        filters.forEach(btn=>btn.onclick=()=>{
            filters.forEach(item=>item.setAttribute("aria-pressed",String(item===btn)));
            const cat=btn.dataset.category;
            let count=0;
            posts.forEach(post=>{
                post.hidden=!!cat && post.dataset.story!==cat;
                if(!post.hidden)count++;
            });
            this.querySelector("[data-summary]")!.textContent="已显示 "+count+" 篇文章";
        });
    }
}
if(!customElements.get("journal-feed")) customElements.define("journal-feed", JournalFeed);

class ChapterList extends HTMLElement {
    connectedCallback() {
        const input = this.querySelector("input")!;
        const items = Array.from(this.querySelectorAll("li"));
        this.querySelector("label")!.hidden = false;
        input.oninput = () => {
            const query = input.value.trim().toLowerCase();
            for(const item of items) item.hidden = !item.textContent?.toLowerCase().includes(query);
            this.querySelector<HTMLElement>(".result")!.hidden = items.some(item => !item.hidden);
        };
        input.dispatchEvent(new Event("input"));
    }
}
if(!customElements.get("chapter-list"))customElements.define("chapter-list",ChapterList);


class SeriesOutline extends HTMLElement {
    connectedCallback() {
        const details = this.querySelector("details")!;
        details.ontoggle = () => {
            if (!details.open) return;
            const list = details.querySelector("nav")!;
            const active = list.querySelector<HTMLElement>('[aria-current="page"]');
            if (active) list.scrollTop = active.offsetTop - (list.clientHeight - active.offsetHeight) / 2;
        };
    }
}
if (!customElements.get("series-outline")) customElements.define("series-outline", SeriesOutline);
