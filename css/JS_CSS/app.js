/* app.js — 页面交互：搜索引擎切换（记忆上次选择）、链接渲染、编辑模式
   （网址/分类增删改）、拖拽排序（含跨分类）、导入导出与恢复默认。
   数据层见 store.js（NavStore）。 */
(function () {
    "use strict"

    var Store = window.NavStore
    if (!Store) return

    var SRCH_KEY = "nav_srch_v1", TOAST_MS = 2200

    function $(sel, root) { return (root || document).querySelector(sel) }
    function $all(sel, root) { return [...(root || document).querySelectorAll(sel)] }
    function $btn(sel, fn) { var el = $(sel); if (el) el.addEventListener("click", fn) }
    /* 读写 localStorage 偏好，失败静默降级 */
    function getPref(k) { try { return localStorage.getItem(k) } catch (e) { return null } }
    function setPref(k, v) { try { localStorage.setItem(k, v) } catch (e) {} }

    /* ------------------------------------------------ 1. 搜索引擎切换
       每项：提交地址、参数名、占位文字、可选隐藏参数（hl / tbm） */
    var ENGINES = {
        bing: ["https://cn.bing.com/search", "q", "必应 搜索"],
        baidu: ["https://www.baidu.com/s", "word", "百度一下，你就知道"],
        google: ["https://www.google.com/search", "q", "Google 搜索"],
        lookao: ["https://zh.wikipedia.org/w/index.php", "search", "维基百科"],
        scholar: ["https://scholar.google.com/scholar", "q", "中英文文献检索", { hl: "zh-CN" }],
        image: ["https://www.google.com/search", "q", "海量图片搜索", { tbm: "isch" }],
        torrent: ["https://www.shodan.io/search", "query", "shodan搜索"]
    }

    var searchForm = $(".search-form")
    var searchInput = $(".search-keyword")
    var searchTabs = $(".search-tab")
    var segThumb = searchTabs && $(".seg-thumb", searchTabs)

    /* 让滑块贴合当前选中的引擎标签 */
    function syncSegThumb() {
        var active = searchTabs && $(".active", searchTabs)
        if (!active) return
        var ar = active.getBoundingClientRect()
        if (!ar.width) return
        segThumb.style.width = ar.width + "px"
        segThumb.style.height = ar.height + "px"
        /* 先归零再量滑块自身原点：按容器实际口径对齐，避免边框/内边距偏移 */
        segThumb.style.transform = "translate(0,0)"
        var tr = segThumb.getBoundingClientRect()
        segThumb.style.transform = `translate(${ar.left - tr.left}px,${ar.top - tr.top}px)`
    }

    function applyEngine(key) {
        var cfg = ENGINES[key]
        if (!cfg || !searchForm || !searchInput) return
        searchForm.setAttribute("action", cfg[0])
        searchInput.setAttribute("name", cfg[1])
        searchInput.setAttribute("placeholder", cfg[2])

        $all(".search-hidden", searchForm).forEach(el => el.remove())
        if (cfg[3]) for (var k in cfg[3]) {
            var hidden = document.createElement("input")
            hidden.type = "hidden"
            hidden.className = "search-hidden"
            hidden.name = k
            hidden.value = cfg[3][k]
            searchForm.insertBefore(hidden, searchInput)
        }

        $all("span", searchTabs).forEach(tab => tab.classList.toggle("active", tab.classList.contains(key)))
        syncSegThumb()
    }

    searchTabs && searchTabs.addEventListener("click", e => {
        var tab = e.target.closest("span")
        if (!tab || !searchTabs.contains(tab)) return
        var key = tab.className.split(/\s+/)[0]         /* 首个 token 即引擎标识 */
        if (!ENGINES[key]) return
        applyEngine(key)
        setPref(SRCH_KEY, key)
        searchInput && searchInput.focus()
    })

    /* 启动恢复上次选择，非法值回退必应 */
    var saved = getPref(SRCH_KEY)
    applyEngine(ENGINES[saved] ? saved : "bing")
    window.addEventListener("resize", syncSegThumb)
    window.addEventListener("load", syncSegThumb)

    /* ------------------------------------------------ 2. 链接列表渲染 */

    var info = $(".work-link .info")
    var workLink = $(".work-link")

    const toolBtn = (cls, act, g, i, icon, title) =>
        `<a href="javascript:;" class="${cls}" data-act="${act}" data-g="${g}"${i != null ? ` data-i="${i}"` : ""} title="${title}"><i class="fa fa-${icon}"></i></a>`

    function linkItemHtml(item, g, i) {
        return `<li class="nv-item" draggable="true" data-g="${g}" data-i="${i}">` +
            `<a class="nv-link site-btn" href="${Store.esc(item.url)}" target="_blank" rel="noopener" title="${Store.esc(item.name)} — ${Store.esc(item.url)}">` +
            `<span class="nv-name">${Store.esc(item.name)}</span></a>` +
            `<span class="nv-tools">${toolBtn("nv-tool", "edit", g, i, "pencil", "编辑")}` +
            `${toolBtn("nv-tool nv-tool-del", "del", g, i, "times", "删除")}</span></li>`
    }

    function render() {
        if (!info) return
        var list = Store.all()

        /* 全部分类收进一张拉通的玻璃大卡片，一排一个分类：
           左列分类名，右列链接瓦片；列数由 syncCols() 按真实宽度算，放不下自然换行。 */
        if (!list.length) {
            info.innerHTML = `<div class="nv-blank">还没有任何分类，点击右上角齿轮后「新增分类」开始。</div>`
        } else {
            info.innerHTML = `<div class="nv-board glass">` + list.map((group, g) =>
                `<div class="nv-group" data-g="${g}">` +
                `<div class="nv-cat" data-g="${g}"><span class="nv-cat-dot"></span>` +
                `<span class="nv-cat-name" title="${Store.esc(group.tag)}">${Store.esc(group.tag)}</span>` +
                `<span class="nv-cat-tools">${toolBtn("nv-cat-edit", "rename-cat", g, null, "pencil", "重命名分类")}` +
                `${toolBtn("nv-cat-del", "del-cat", g, null, "trash-o", "删除分类")}</span></div>` +
                `<ul class="nv-links">` +
                (group.link.length
                    ? group.link.map((item, i) => linkItemHtml(item, g, i)).join("")
                    : `<li class="nv-empty" data-g="${g}">空分类，拖一个链接进来，或点击右上角齿轮后「新增网址」</li>`) +
                `</ul></div>`
            ).join("") + `</div>`
        }

        if (workLink) workLink.style.opacity = "1"
        syncCols()
    }

    /* --------------------------------------------- 链接瓦片的列数
       不限定行数：按可用宽度一行能放几个就放几个，放不下的自然
       换到下一行（minTile 只是「还算放得下」的最小宽度）。 */

    var TILE_MIN = 132, TILE_MIN_EDIT = 186

    /* 链接列可用宽度（网格第二列；单列布局时即整行） */
    function linksTrackWidth(group) {
        var parts = getComputedStyle(group).gridTemplateColumns.split(/\s+/)
        for (var i = parts.length - 1; i >= 0; i--) {
            var v = parseFloat(parts[i])
            if (!isNaN(v)) return v
        }
        return group.clientWidth
    }

    function syncCols() {
        if (!info) return
        var edit = document.body.classList.contains("nv-edit-mode")
        var minTile = edit ? TILE_MIN_EDIT : TILE_MIN

        $all(".nv-group", info).forEach(group => {
            var ul = $(".nv-links", group)
            if (!ul) return
            /* 空分类占位块横跨整行，不参与分列 */
            if ($(".nv-empty", ul)) { ul.style.removeProperty("--cols"); return }
            var n = ul.children.length
            if (!n) return

            var gap = parseFloat(getComputedStyle(ul).columnGap) || 8
            var avail = linksTrackWidth(group)
            if (!avail) return

            /* 按真实可用宽度排：能放几列放几列，放不下自然换行，不凑行数 */
            var cols = Math.min(n, Math.max(1, Math.floor((avail + gap) / (minTile + gap))))

            ul.style.setProperty("--cols", cols)
        })
    }

    /* 尺寸变化只重算一次，避免 resize 反复强制布局 */
    var colsRaf = 0
    function queueCols() {
        if (colsRaf) return
        colsRaf = requestAnimationFrame(() => { colsRaf = 0; syncCols() })
    }

    window.addEventListener("resize", queueCols)
    window.addEventListener("load", queueCols)
    window.navAppRefresh = render             /* Store 数据变化后回调刷新 */

    /* ------------------------------------------------------- 拖拽排序 */

    var drag = null

    function clearDropMarks() {
        $all(".nv-drop-before, .nv-drop-after, .nv-dragging", info)
            .forEach(el => el.classList.remove("nv-drop-before", "nv-drop-after", "nv-dragging"))
    }

    /* 从元素自身或所属行读取分类下标 */
    function rowGroup(el) {
        var g = parseInt(el.getAttribute("data-g"), 10)
        if (isNaN(g)) {
            var owner = el.closest("[data-g]")
            if (owner) g = parseInt(owner.getAttribute("data-g"), 10)
        }
        if (isNaN(g)) {
            var ul = el.closest("ul")
            var cat = ul && $(".nv-cat", ul)
            if (cat) g = parseInt(cat.getAttribute("data-g"), 10)
        }
        return g
    }

    /* 拖到分类名上时，落到它对应的链接网格里 */
    function rowList(el) {
        var ul = el.closest("ul")
        if (ul && info.contains(ul)) return ul
        var group = el.closest(".nv-group")
        var list = group && $(".nv-links", group)
        return list && info.contains(list) ? list : null
    }

    if (info) {
        info.addEventListener("dragstart", e => {
            var item = e.target.closest(".nv-item")
            if (!item || !info.contains(item)) return
            drag = { g: +item.getAttribute("data-g"), i: +item.getAttribute("data-i") }
            item.classList.add("nv-dragging")
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move"
                var a = $("a", item)
                e.dataTransfer.setData("text/plain", a ? a.getAttribute("href") : "")
            }
        })

        info.addEventListener("dragend", () => { clearDropMarks(); drag = null })

        info.addEventListener("dragover", e => {
            if (!drag) return
            var target = e.target.closest(".nv-item")
            var empty = e.target.closest(".nv-empty")
            var ul = rowList(e.target)
            if (!ul) return

            e.preventDefault()
            if (e.dataTransfer) e.dataTransfer.dropEffect = "move"

            clearDropMarks()
            if (empty && !target) { empty.classList.add("nv-drop-before"); return }
            if (!target || target.classList.contains("nv-dragging")) return
            /* 瓦片可能排成两行：跨行按纵向判断，同一行内按横向判断 */
            var r = target.getBoundingClientRect(), before
            if (e.clientY < r.top) before = true
            else if (e.clientY > r.bottom) before = false
            else before = e.clientX < r.left + r.width / 2
            target.classList.add(before ? "nv-drop-before" : "nv-drop-after")
        })

        info.addEventListener("drop", e => {
            if (!drag) return
            var ul = rowList(e.target)
            if (!ul) return
            e.preventDefault()
            e.stopPropagation()

            var from = drag
            var target = e.target.closest(".nv-item")
            var empty = e.target.closest(".nv-empty")

            if (empty && !target) {
                Store.moveLink(from.g, from.i, rowGroup(empty), 0)       /* 空分类：放第一位 */
            } else if (target && !target.classList.contains("nv-dragging")) {
                var toI = +target.getAttribute("data-i")
                if (target.classList.contains("nv-drop-after")) toI += 1
                Store.moveLink(from.g, from.i, +target.getAttribute("data-g"), toI)
            } else {
                var g = rowGroup(ul)                                     /* 行尾空白：追加末尾 */
                if (isNaN(g)) return
                Store.moveLink(from.g, from.i, g, 9999)
            }

            clearDropMarks()
            drag = null
        })
    }

    /* 页面空白处接受拖入 JSON 文件（拖链接时不生效） */
    document.addEventListener("dragover", e => { if (!drag) e.preventDefault() })
    document.addEventListener("drop", e => {
        var file = !drag && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]
        if (!file) return
        e.preventDefault()
        readJsonFile(file)
    })

    function readJsonFile(file) {
        var reader = new FileReader()
        reader.onload = () => {
            var res = Store.importJSON(reader.result)
            toast(res.ok ? `已导入 ${res.count} 个分类` : res.msg)
        }
        reader.readAsText(file)
    }

    /* ------------------------------------------ 3. 编辑 / 删除（委托） */

    if (info) info.addEventListener("click", e => {
        var trigger = e.target.closest(".nv-tool, .nv-cat-edit, .nv-cat-del")
        if (!trigger || !info.contains(trigger)) return
        e.preventDefault()
        e.stopPropagation()

        var act = trigger.getAttribute("data-act")
        var g = +trigger.getAttribute("data-g")

        if (act === "del-cat") {
            var catName = (Store.all()[g] || {}).tag || ""
            if (confirm(`删除分类「${catName}」及其中的全部链接？`)) {
                Store.removeCategory(g)
                toast(`已删除分类「${catName}」`)
            }
        } else if (act === "rename-cat") {
            openCatModal({ g })
        } else {
            var i = +trigger.getAttribute("data-i")
            var item = Store.linkAt(g, i)
            if (!item) return
            if (act === "edit") openLinkModal({ g, i, item })
            else if (confirm(`删除「${item.name}」？`)) {
                Store.removeLink(g, i)
                toast(`已删除「${item.name}」`)
            }
        }
    })

    /* --------------------------------------------------------- 弹窗
       formMode: link | cat；editing 为编辑坐标（新增时为 null） */

    var modal = $("#nv-modal"), formMode = "link", editing = null

    function openModal() {
        modal.classList.add("open")
        modal.setAttribute("aria-hidden", "false")
        document.body.classList.add("nv-locked")
    }

    function closeModal() {
        modal.classList.remove("open")
        modal.setAttribute("aria-hidden", "true")
        document.body.classList.remove("nv-locked")
        editing = null
    }

    /* 两个表单共用：标题 + 表单切换 + 打开 + 延迟聚焦（cat 表单同时全选） */
    function openModalFrame(title, linkForm, focusEl) {
        formMode = linkForm ? "link" : "cat"
        $("#nv-modal-title").textContent = title
        $("#nv-form-link").toggleAttribute("hidden", !linkForm)
        $("#nv-form-cat").toggleAttribute("hidden", linkForm)
        openModal()
        setTimeout(() => { focusEl.focus(); if (!linkForm) focusEl.select() }, 50)
    }

    function openLinkModal(opts) {
        editing = opts && typeof opts.g === "number" ? { g: opts.g, i: opts.i } : null

        var cats = Store.categories()
        if (!cats.length) { toast("还没有分类，请先新增分类"); return openCatModal() }

        /* 分类下拉框：只列已有分类 */
        var select = $("#nv-category")
        select.innerHTML = cats.map(tag =>
            `<option value="${Store.esc(tag)}">${Store.esc(tag)}</option>`).join("")

        $("#nv-name").value = opts && opts.item ? opts.item.name : ""
        $("#nv-url").value = opts && opts.item ? opts.item.url : ""
        var current = editing ? Store.all()[editing.g] : null
        select.value = current ? current.tag : cats[cats.length - 1]

        openModalFrame(editing ? "编辑网址" : "新增网址", true, $("#nv-name"))
    }

    function openCatModal(opts) {
        editing = opts && typeof opts.g === "number" ? { g: opts.g } : null
        var catInput = $("#nv-cat-name")
        catInput.value = (editing ? Store.all()[editing.g] : null)?.tag || ""
        openModalFrame(editing ? "重命名分类" : "新增分类", false, catInput)
    }

    function saveForm() {
        if (formMode === "cat") {
            var raw = $("#nv-cat-name").value
            var res = editing ? Store.renameCategory(editing.g, raw) : Store.addCategory(raw)
            if (!res.ok) { toast(res.msg); return }
            closeModal()
            toast(`${editing ? "已重命名为" : "已新增分类"}「${raw.trim()}」`)
            return
        }

        var name = $("#nv-name").value
        var out = Store.saveLink({
            name: name,
            url: $("#nv-url").value,
            tag: $("#nv-category").value,
            g: editing && editing.g,
            i: editing && editing.i
        })
        if (!out.ok) { toast(out.msg); return }
        closeModal()
        toast(`${editing ? "已保存" : "已新增"}「${name.trim()}」`)
    }

    /* 网址输入框失焦时即时补全协议并回显 */
    var urlInput = $("#nv-url")
    urlInput && urlInput.addEventListener("blur", function () {
        var v = Store.normalizeUrl(this.value)
        if (v) this.value = v
    })

    $btn("#nv-save", saveForm)

    modal && modal.addEventListener("click", e => {
        if (e.target.closest("[data-nv-close]")) closeModal()
        e.stopPropagation()      /* 弹窗内点击不冒泡到「退出编辑模式」 */
    })

    document.addEventListener("keydown", e => {
        var open = modal && modal.classList.contains("open")
        if (e.key === "Escape") { open ? closeModal() : setEditMode(false); return }
        if (e.key === "Enter" && open && e.target.tagName !== "TEXTAREA") {
            e.preventDefault()
            saveForm()
        }
    })

    /* ------------------------------------------------------- 夜间模式 */

    var THEME_KEY = "nav_theme_v1"
    var themeBtn = $("#nav-theme")

    /* 图标：浅色显示月亮（点了变暗），深色显示太阳；主题记在 localStorage，首次访问默认浅色 */
    function paintThemeButton(dark) {
        var icon = themeBtn && themeBtn.querySelector(".fa")
        if (icon) {
            icon.classList.toggle("fa-moon-o", !dark)
            icon.classList.toggle("fa-sun-o", dark)
        }
        themeBtn.setAttribute("title", dark ? "浅色模式" : "夜间模式")
    }

    function setTheme(dark) {
        document.documentElement.classList.toggle("dark", !!dark)
        paintThemeButton(!!dark)
    }

    setTheme(getPref(THEME_KEY) === "dark")

    themeBtn && themeBtn.addEventListener("click", e => {
        e.stopPropagation()
        var dark = !document.documentElement.classList.contains("dark")
        setTheme(dark)
        setPref(THEME_KEY, dark ? "dark" : "light")
    })

    /* ----------------------------------------------------- 顶部工具栏 */

    /* 齿轮切换编辑模式：控制工具栏与编辑/删除按钮显隐 */
    function setEditMode(on) {
        var next = !!on
        if (next === document.body.classList.contains("nv-edit-mode")) return
        document.body.classList.toggle("nv-edit-mode", next)
        queueCols()      /* 编辑模式瓦片要让位悬浮按钮，列数需重算 */
    }

    $btn("#nav-gear", e => {
        e.stopPropagation()
        setEditMode(!document.body.classList.contains("nv-edit-mode"))
    })

    /* 点击页面空白处退出编辑模式（弹窗与工具条上的点击除外） */
    document.addEventListener("click", e => {
        if (document.body.classList.contains("nv-edit-mode") &&
            !e.target.closest("#nav-gear, #nav-toolbar, .nv-modal, .nv-tools, .nv-cat-tools")) setEditMode(false)
    })

    $btn("#nv-add-url", () => openLinkModal(null))
    $btn("#nv-add-cat", () => openCatModal())
    $btn("#nv-export", () => {
        var url = URL.createObjectURL(new Blob([Store.exportJSON()], { type: "application/json" }))
        var a = document.createElement("a")
        a.href = url
        a.download = `nav-links-${new Date().toISOString().slice(0, 10)}.json`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        toast("已导出 JSON 文件")
    })
    $btn("#nv-import", () => $("#nv-import-file").click())
    $btn("#nv-reset", () => {
        if (!confirm("恢复默认设置会清除当前所有分类和网址，确定继续？")) return
        Store.reset()
        toast("已恢复默认设置")
    })

    var importFile = $("#nv-import-file")
    importFile && importFile.addEventListener("change", function () {
        this.files && this.files[0] && readJsonFile(this.files[0])
        this.value = ""
    })

    /* ----------------------------------------------------------- 提示 */

    function toast(msg) {
        var el = $("#nv-toast")
        if (!el) return
        el.textContent = msg
        el.classList.add("show")
        clearTimeout(toast.t)
        toast.t = setTimeout(() => el.classList.remove("show"), TOAST_MS)
    }

    /* ----------------------------------------------------------- 启动 */

    /* 顶栏卡片已移除：滚动后给 header 垫一薄层，保证按钮浮在内容上仍可读 */
    var header = $("#site-header")
    if (header) {
        var syncHeader = () => header.classList.toggle("scrolled", window.scrollY > 8)
        window.addEventListener("scroll", syncHeader, { passive: true })
        syncHeader()
    }

    Store.start()
    render()
})()
