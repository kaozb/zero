/* ---------------------------------------------------------------
 * app.js — 页面交互层
 *
 *   1. 搜索引擎切换（记住上次选择）
 *   2. 链接列表渲染
 *   3. 编辑模式：网址 / 分类的增删改
 *   4. 拖拽排序（含跨分类）
 *   5. 导入导出、恢复默认
 *
 * 依赖：store.js（NavStore）
 * 已用原生 DOM API 重写，不再依赖 jQuery。
 * --------------------------------------------------------------- */
(function () {
    "use strict"

    var Store = window.NavStore
    if (!Store) return

    var SRCH_KEY = "nav_srch_v1"
    var TOAST_MS = 2200

    /* ------------------------------------------------------------ 小工具 */

    function $(sel, root) {
        return (root || document).querySelector(sel)
    }

    function $all(sel, root) {
        return Array.prototype.slice.call((root || document).querySelectorAll(sel))
    }

    function esc(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;")
    }

    /* 读写在 localStorage 的偏好，失败时静默降级为默认值 */
    function getPref(key) {
        try {
            return window.localStorage.getItem(key)
        } catch (e) {
            return null
        }
    }

    function setPref(key, value) {
        try {
            window.localStorage.setItem(key, value)
        } catch (e) {
        }
    }

    /* --------------------------------------------------- 1. 搜索引擎切换 */

    /* 每个引擎对应的表单提交地址、查询参数名、占位文字 */
    var ENGINES = {
        bing: { action: "https://cn.bing.com/search", name: "q", placeholder: "必应 搜索" },
        baidu: { action: "https://www.baidu.com/s", name: "word", placeholder: "百度一下，你就知道" },
        google: { action: "https://www.google.com/search", name: "q", placeholder: "Google 搜索" },
        lookao: { action: "https://zh.wikipedia.org/w/index.php", name: "search", placeholder: "维基百科" },
        scholar: { action: "https://scholar.google.com/scholar", name: "q", placeholder: "中英文文献检索", hl: "zh-CN" },
        image: { action: "https://www.google.com/search", name: "q", placeholder: "海量图片搜索", tbm: "isch" },
        torrent: { action: "https://www.shodan.io/search", name: "query", placeholder: "shodan搜索" }
    }

    var searchForm = $(".search-form")
    var searchInput = $(".search-keyword")
    var searchTabs = $(".search-tab")
    var segThumb = searchTabs ? $(".seg-thumb", searchTabs) : null

    /* 让滑块贴合当前选中的引擎标签 */
    function syncSegThumb() {
        if (!searchTabs || !segThumb) return
        var active = $(".active", searchTabs)
        if (!active) return
        var ar = active.getBoundingClientRect()
        if (!ar.width) return
        segThumb.style.width = ar.width + "px"
        segThumb.style.height = ar.height + "px"
        /* 先归零再量一次滑块自身的原点：浏览器按哪种口径算容器原点，
           这里就按哪种口径对齐，避免边框 / 内边距带来的偏移 */
        segThumb.style.transform = "translate(0,0)"
        var tr = segThumb.getBoundingClientRect()
        segThumb.style.transform = "translate(" + (ar.left - tr.left) + "px," +
            (ar.top - tr.top) + "px)"
    }

    function applyEngine(key) {
        var cfg = ENGINES[key]
        if (!cfg || !searchForm || !searchInput) return

        searchForm.setAttribute("action", cfg.action)
        searchInput.setAttribute("name", cfg.name)
        searchInput.setAttribute("placeholder", cfg.placeholder)

        /* 学术/图片需要在提交时附带隐藏参数（hl / tbm） */
        $all(".search-hidden", searchForm).forEach(function (el) {
            el.parentNode.removeChild(el)
        })
        ;["hl", "tbm"].forEach(function (extra) {
            if (!cfg[extra]) return
            var hidden = document.createElement("input")
            hidden.type = "hidden"
            hidden.className = "search-hidden"
            hidden.name = extra
            hidden.value = cfg[extra]
            searchForm.insertBefore(hidden, searchInput)
        })

        if (searchTabs) {
            $all("span", searchTabs).forEach(function (tab) {
                tab.classList.toggle("active", tab.classList.contains(key))
            })
        }
        syncSegThumb()
    }

    if (searchTabs) {
        searchTabs.addEventListener("click", function (e) {
            var tab = e.target.closest("span")
            if (!tab || !searchTabs.contains(tab)) return
            /* 取 className 里的第一个 token 作为引擎标识 */
            var key = (tab.className || "").split(/\s+/)[0]
            if (!ENGINES[key]) return
            applyEngine(key)
            setPref(SRCH_KEY, key)
            if (searchInput) searchInput.focus()
        })
    }

    /* 启动时恢复上次选择，非法值回退到必应 */
    ;(function initEngine() {
        var saved = getPref(SRCH_KEY)
        if (!saved || !ENGINES[saved]) saved = "bing"
        applyEngine(saved)
    })()

    /* 字体加载完 / 窗口尺寸变化后，滑块要重新贴合一次 */
    window.addEventListener("resize", syncSegThumb)
    window.addEventListener("load", syncSegThumb)

    /* --------------------------------------------------- 2. 链接列表渲染 */

    var info = $(".work-link .info")
    var workLink = $(".work-link")

    function catToolsHtml(g) {
        return '<span class="nv-cat-tools">' +
            '<a href="javascript:;" class="nv-cat-edit" data-act="rename-cat" data-g="' + g +
            '" title="重命名分类"><i class="fa fa-pencil"></i></a>' +
            '<a href="javascript:;" class="nv-cat-del" data-act="del-cat" data-g="' + g +
            '" title="删除分类"><i class="fa fa-trash-o"></i></a>' +
            "</span>"
    }

    function linkItemHtml(item, g, i) {
        return '<li class="nv-item" draggable="true" data-g="' + g + '" data-i="' + i + '">' +
            '<a class="nv-link site-btn" href="' + esc(item.url) + '" target="_blank" rel="noopener" title="' +
            esc(item.name + " — " + item.url) + '">' +
            '<span class="nv-name">' + esc(item.name) + "</span></a>" +
            '<span class="nv-tools">' +
            '<a href="javascript:;" class="nv-tool" data-act="edit" data-g="' + g + '" data-i="' + i +
            '" title="编辑"><i class="fa fa-pencil"></i></a>' +
            '<a href="javascript:;" class="nv-tool nv-tool-del" data-act="del" data-g="' + g +
            '" data-i="' + i + '" title="删除"><i class="fa fa-times"></i></a>' +
            "</span></li>"
    }

    function render() {
        if (!info) return
        var list = Store.all()
        var html = ""

        /* 全部分类收进一张拉通的玻璃大卡片，里面一排一个分类：
           左列是分类名，右列是链接瓦片；瓦片最多两行，列数由 syncCols() 算。 */
        if (!list.length) {
            html = '<div class="nv-blank">还没有任何分类，点击右上角齿轮后「新增分类」开始。</div>'
        } else {
            html += '<div class="nv-board glass">'
            list.forEach(function (group, g) {
                html += '<div class="nv-group" data-g="' + g + '">'

                html += '<div class="nv-cat" data-g="' + g + '">' +
                    '<span class="nv-cat-dot"></span>' +
                    '<span class="nv-cat-name" title="' + esc(group.tag) + '">' +
                    esc(group.tag) + "</span>" +
                    '<span class="nv-cat-count">' + group.link.length + "</span>" +
                    catToolsHtml(g) +
                    "</div>"

                if (!group.link.length) {
                    html += '<ul class="nv-links">' +
                        '<li class="nv-empty" data-g="' + g + '">' +
                        '<span class="nv-empty-hint">空分类，拖一个链接进来，或点击右上角齿轮后「新增网址」</span>' +
                        "</li></ul>"
                } else {
                    html += '<ul class="nv-links">'
                    group.link.forEach(function (item, i) {
                        html += linkItemHtml(item, g, i)
                    })
                    html += "</ul>"
                }

                html += "</div>"
            })
            html += "</div>"
        }

        info.innerHTML = html
        if (workLink) workLink.style.opacity = "1"
        syncCols()
        observeReveal()
    }

    /* --------------------------------------------- 链接瓦片的列数 */

    /* 一个分类里的链接最多排两行：
       一行放得下就只排一行；放不下时折成两行，并把链接均分到两行
       （8 个链接 → 4 列 × 2 行，而不是 6 + 2 那样长短不齐）。
       「两行」是硬约束：链接特别多时宁可把瓦片排窄，也不再长出第三行。
       列数写进 --cols 交给 CSS 生成网格。 */
    var TILE_MIN = 132          /* 常态下每列最小宽度 */
    var TILE_MIN_EDIT = 186     /* 编辑模式下要给悬浮按钮让位 */
    /* 为了守住两行，列宽可以再压到这个下限；压到下限仍放不下时
       （只出现在极窄屏 + 极多链接的组合里）才会多出一行 */
    var TILE_FLOOR = 96
    var TILE_FLOOR_EDIT = 140
    var TILE_MAX = 224          /* 每列最大宽度：链接少的分类不至于被拉成几根长杠 */

    /* 取分类行里链接那一列的可用宽度（第二列；单列布局时就是整行） */
    function linksTrackWidth(group) {
        var tpl = window.getComputedStyle(group).gridTemplateColumns
        var parts = tpl.split(/\s+/).map(parseFloat).filter(function (v) {
            return !isNaN(v)
        })
        return parts.length ? parts[parts.length - 1] : group.clientWidth
    }

    function syncCols() {
        if (!info) return
        var edit = document.body.classList.contains("nv-edit-mode")
        var minTile = edit ? TILE_MIN_EDIT : TILE_MIN
        var floorTile = edit ? TILE_FLOOR_EDIT : TILE_FLOOR

        $all(".nv-group", info).forEach(function (group) {
            var ul = $(".nv-links", group)
            if (!ul) return

            /* 空分类的占位块要横跨整行，不参与分列 */
            if ($(".nv-empty", ul)) {
                ul.style.removeProperty("--cols")
                ul.removeAttribute("data-dense")
                return
            }

            var n = ul.children.length
            if (!n) return

            var gap = parseFloat(window.getComputedStyle(ul).columnGap) || 8
            var avail = linksTrackWidth(group)
            if (!avail) return

            /* 一行最多能放几列（先按常规最小宽度算） */
            var maxCols = Math.max(1, Math.floor((avail + gap) / (minTile + gap)))
            /* 一行放得下就一行，否则均分成两行 */
            var cols = n <= maxCols ? n : Math.min(maxCols, Math.ceil(n / 2))

            /* 两行是硬约束：链接多到两行放不下时，允许瓦片比常规宽度更窄，
               直到列宽压到下限为止（再窄就真的放不下文字了） */
            var need = Math.ceil(n / 2)
            if (cols < need) {
                var floorCols = Math.max(1, Math.floor((avail + gap) / (floorTile + gap)))
                cols = Math.min(need, floorCols)
            }

            ul.style.setProperty("--cols", cols)
            /* 瓦片被压到比常规宽度还窄时标记一下，让间距收一点 */
            if (cols > maxCols) {
                ul.setAttribute("data-dense", "")
            } else {
                ul.removeAttribute("data-dense")
            }
            /* 只有一两个链接时不必拉满整行，否则瓦片会变成一根长杠 */
            if (cols <= 2) {
                ul.style.maxWidth = cols * TILE_MAX + (cols - 1) * gap + "px"
            } else {
                ul.style.removeProperty("max-width")
            }
        })
    }

    /* 尺寸变化只重算一次，避免 resize 时反复强制布局 */
    var colsRaf = 0

    function queueCols() {
        if (colsRaf) return
        colsRaf = window.requestAnimationFrame(function () {
            colsRaf = 0
            syncCols()
        })
    }

    window.addEventListener("resize", queueCols)
    window.addEventListener("load", queueCols)

    /* ------------------------------------------------- 卡片入场渐显 */

    var revealObserver = null
    var revealed = []

    function observeReveal() {
        if (!info) return
        /* 重新渲染后旧的观察目标已经失效，先摘掉 */
        revealed.forEach(function (el) {
            if (revealObserver) revealObserver.unobserve(el)
        })
        revealed = []

        var groups = $all(".nv-group", info)
        if (!groups.length) return

        var reduced = window.matchMedia &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
        if (reduced || !("IntersectionObserver" in window)) {
            return
        }

        if (!revealObserver) {
            revealObserver = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (!entry.isIntersecting) return
                    entry.target.classList.add("is-anim")
                    revealObserver.unobserve(entry.target)
                })
            }, { rootMargin: "0px 0px -6% 0px", threshold: 0.05 })
        }

        groups.forEach(function (el, i) {
            /* 同屏的卡片依次错开入场，像液面上一圈圈荡开的波纹 */
            el.style.setProperty("--d", (i % 6) * 45 + "ms")
            var r = el.getBoundingClientRect()
            if (r.top < window.innerHeight && r.bottom > 0) {
                /* 首屏内的卡片直接入场，不用等观察器 */
                el.classList.add("is-anim")
            } else {
                /* 屏幕之外的等滚到时再入场 */
                revealObserver.observe(el)
                revealed.push(el)
            }
        })
    }

    /* Store 在数据变化后回调这里刷新视图 */
    window.navAppRefresh = render

    /* --------------------------------------------------------- 拖拽排序 */

    var drag = null

    function clearDropMarks() {
        $all(".nv-drop-before, .nv-drop-after, .nv-dragging", info).forEach(function (el) {
            el.classList.remove("nv-drop-before", "nv-drop-after", "nv-dragging")
        })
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

    if (info) {
        info.addEventListener("dragstart", function (e) {
            var item = e.target.closest(".nv-item")
            if (!item || !info.contains(item)) return
            drag = {
                g: parseInt(item.getAttribute("data-g"), 10),
                i: parseInt(item.getAttribute("data-i"), 10)
            }
            item.classList.add("nv-dragging")
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move"
                var a = $("a", item)
                e.dataTransfer.setData("text/plain", (a && a.getAttribute("href")) || "")
            }
        })

        info.addEventListener("dragend", function (e) {
            var item = e.target.closest(".nv-item")
            if (!item) return
            clearDropMarks()
            drag = null
        })

        /* 从元素自身或所属行读取分类下标 */
        function rowList(el) {
            var ul = el.closest("ul")
            if (ul && info.contains(ul)) return ul
            /* 拖到左侧分类名上时，落到它对应的链接网格里 */
            var group = el.closest(".nv-group")
            var list = group && $(".nv-links", group)
            return list && info.contains(list) ? list : null
        }

        info.addEventListener("dragover", function (e) {
            if (!drag) return
            var target = e.target.closest(".nv-item")
            var empty = e.target.closest(".nv-empty")
            var ul = rowList(e.target)
            if (!ul) return

            e.preventDefault()
            if (e.dataTransfer) e.dataTransfer.dropEffect = "move"

            clearDropMarks()
            if (empty && !target) {
                empty.classList.add("nv-drop-before")
                return
            }
            if (!target || target.classList.contains("nv-dragging")) return
            var rect = target.getBoundingClientRect()
            /* 瓦片可能排成两行：跨行时按纵向判断，同一行内按横向判断 */
            var before
            if (e.clientY < rect.top) {
                before = true
            } else if (e.clientY > rect.bottom) {
                before = false
            } else {
                before = e.clientX < rect.left + rect.width / 2
            }
            target.classList.add(before ? "nv-drop-before" : "nv-drop-after")
        })

        info.addEventListener("drop", function (e) {
            if (!drag) return
            var ul = rowList(e.target)
            if (!ul) return
            e.preventDefault()
            e.stopPropagation()

            var from = { g: drag.g, i: drag.i }
            var target = e.target.closest(".nv-item")
            var empty = e.target.closest(".nv-empty")

            if (empty && !target) {
                /* 空分类：放到第一个位置 */
                Store.moveLink(from.g, from.i, rowGroup(empty), 0)
            } else if (target && !target.classList.contains("nv-dragging")) {
                var toG = parseInt(target.getAttribute("data-g"), 10)
                var toI = parseInt(target.getAttribute("data-i"), 10)
                if (target.classList.contains("nv-drop-after")) toI += 1
                Store.moveLink(from.g, from.i, toG, toI)
            } else {
                /* 拖到行尾空白处：追加到该分类末尾 */
                var g = rowGroup(ul)
                if (isNaN(g)) return
                Store.moveLink(from.g, from.i, g, 9999)
            }

            clearDropMarks()
            drag = null
        })
    }

    /* 页面空白处接受拖入的 JSON 文件（拖链接时不生效） */
    document.addEventListener("dragover", function (e) {
        if (drag) return
        e.preventDefault()
    })

    document.addEventListener("drop", function (e) {
        if (drag) return
        var dt = e.dataTransfer
        var file = dt && dt.files && dt.files[0]
        if (!file) return
        e.preventDefault()
        readJsonFile(file)
    })

    function readJsonFile(file) {
        var reader = new FileReader()
        reader.onload = function () {
            var res = Store.importJSON(reader.result)
            toast(res.ok ? "已导入 " + res.count + " 个分类" : res.msg)
        }
        reader.readAsText(file)
    }

    /* --------------------------------------------- 3. 编辑 / 删除（委托） */

    if (info) {
        info.addEventListener("click", function (e) {
            var trigger = e.target.closest(".nv-tool, .nv-cat-edit, .nv-cat-del")
            if (!trigger || !info.contains(trigger)) return
            e.preventDefault()
            e.stopPropagation()

            var act = trigger.getAttribute("data-act")
            var g = parseInt(trigger.getAttribute("data-g"), 10)

            if (act === "del-cat") {
                var group = Store.all()[g]
                var catName = group ? group.tag : ""
                if (window.confirm('删除分类「' + catName + '」及其中的全部链接？')) {
                    Store.removeCategory(g)
                    toast("已删除分类「" + catName + "」")
                }
                return
            }

            if (act === "rename-cat") {
                openCatModal({ g: g })
                return
            }

            /* 余下为链接上的编辑/删除 */
            var i = parseInt(trigger.getAttribute("data-i"), 10)
            var item = Store.linkAt(g, i)
            if (!item) return

            if (act === "edit") {
                openLinkModal({ g: g, i: i, item: item })
            } else if (act === "del") {
                if (window.confirm('删除「' + item.name + '」？')) {
                    Store.removeLink(g, i)
                    toast("已删除「" + item.name + "」")
                }
            }
        })
    }

    /* ------------------------------------------------------- 弹窗逻辑 */

    var modal = $("#nv-modal")
    var formMode = "link"   /* link | cat */
    var editing = null      /* { g, i } 编辑时的坐标，新增为 null */

    function openModal() {
        if (!modal) return
        modal.classList.add("open")
        modal.setAttribute("aria-hidden", "false")
        document.body.classList.add("nv-locked")
    }

    function closeModal() {
        if (!modal) return
        modal.classList.remove("open")
        modal.setAttribute("aria-hidden", "true")
        document.body.classList.remove("nv-locked")
        editing = null
    }

    function openLinkModal(opts) {
        formMode = "link"
        editing = opts && typeof opts.g === "number" ? { g: opts.g, i: opts.i } : null
        var item = opts && opts.item

        $("#nv-modal-title").textContent = editing ? "编辑网址" : "新增网址"
        $("#nv-form-link").removeAttribute("hidden")
        $("#nv-form-cat").setAttribute("hidden", "hidden")

        var cats = Store.categories()
        if (!cats.length) {
            toast("还没有分类，请先新增分类")
            openCatModal()
            return
        }

        /* 分类下拉框：只列出已有分类 */
        var select = $("#nv-category")
        select.innerHTML = cats.map(function (tag) {
            return '<option value="' + esc(tag) + '">' + esc(tag) + "</option>"
        }).join("")

        $("#nv-name").value = item ? item.name : ""
        $("#nv-url").value = item ? item.url : ""
        var current = editing ? Store.all()[editing.g] : null
        select.value = current ? current.tag : cats[cats.length - 1]

        openModal()
        setTimeout(function () {
            $("#nv-name").focus()
        }, 50)
    }

    function openCatModal(opts) {
        formMode = "cat"
        /* opts.g 存在即为重命名 */
        editing = opts && typeof opts.g === "number" ? { g: opts.g } : null
        var current = editing ? Store.all()[editing.g] : null

        $("#nv-modal-title").textContent = editing ? "重命名分类" : "新增分类"
        $("#nv-form-cat").removeAttribute("hidden")
        $("#nv-form-link").setAttribute("hidden", "hidden")

        var catInput = $("#nv-cat-name")
        catInput.value = current ? current.tag : ""
        openModal()
        setTimeout(function () {
            catInput.focus()
            catInput.select()
        }, 50)
    }

    function saveForm() {
        if (formMode === "cat") {
            var raw = $("#nv-cat-name").value
            var res = editing
                ? Store.renameCategory(editing.g, raw)
                : Store.addCategory(raw)
            if (!res.ok) {
                toast(res.msg)
                return
            }
            var tag = raw.trim()
            closeModal()
            toast((editing ? "已重命名为「" : "已新增分类「") + tag + "」")
            return
        }

        var out = Store.saveLink({
            name: $("#nv-name").value,
            url: $("#nv-url").value,
            tag: $("#nv-category").value,
            g: editing ? editing.g : undefined,
            i: editing ? editing.i : undefined
        })
        if (!out.ok) {
            toast(out.msg)
            return
        }
        var label = $("#nv-name").value.trim()
        closeModal()
        toast((editing ? "已保存「" : "已新增「") + label + "」")
    }

    /* 把输入框里的地址即时补全后回显，方便用户确认 */
    var urlInput = $("#nv-url")
    if (urlInput) {
        urlInput.addEventListener("blur", function () {
            var v = Store.normalizeUrl(this.value)
            if (v) this.value = v
        })
    }

    var saveBtn = $("#nv-save")
    if (saveBtn) saveBtn.addEventListener("click", saveForm)

    if (modal) {
        modal.addEventListener("click", function (e) {
            if (e.target.closest("[data-nv-close]")) closeModal()
        })
    }

    /* 点击编辑器内部不冒泡到"退出编辑模式"的处理 */
    if (modal) {
        modal.addEventListener("click", function (e) {
            e.stopPropagation()
        })
    }

    document.addEventListener("keydown", function (e) {
        var open = modal && modal.classList.contains("open")
        if (e.key === "Escape") {
            if (open) closeModal()
            else setEditMode(false)
            return
        }
        if (e.key === "Enter" && open && e.target && e.target.tagName !== "TEXTAREA") {
            e.preventDefault()
            saveForm()
        }
    })

    /* ------------------------------------------------------ 夜间模式 */

    /* 主题记在 localStorage，首次访问默认浅色 */
    var THEME_KEY = "nav_theme_v1"
    var themeBtn = $("#nav-theme")

    /* 图标：浅色时显示月亮（点了会变暗），深色时显示太阳 */
    function paintThemeButton(dark) {
        if (!themeBtn) return
        var icon = themeBtn.querySelector(".fa")
        if (icon) {
            icon.classList.toggle("fa-moon-o", !dark)
            icon.classList.toggle("fa-sun-o", dark)
        }
        themeBtn.setAttribute("title", dark ? "浅色模式" : "夜间模式")
    }

    function setTheme(dark, animate) {
        var root = document.documentElement
        root.classList.toggle("dark", !!dark)
        paintThemeButton(!!dark)

        if (animate) {
            /* 只在切换瞬间挂上过渡类，结束后摘掉，
               避免常驻后覆盖其它组件的交互过渡 */
            root.classList.add("theme-anim")
            if (themeBtn) themeBtn.classList.add("switching")
            setTimeout(function () {
                root.classList.remove("theme-anim")
                if (themeBtn) themeBtn.classList.remove("switching")
            }, 320)
        }
    }

    setTheme(getPref(THEME_KEY) === "dark", false)

    if (themeBtn) {
        themeBtn.addEventListener("click", function (e) {
            e.stopPropagation()
            var dark = !document.documentElement.classList.contains("dark")
            setTheme(dark, true)
            setPref(THEME_KEY, dark ? "dark" : "light")
        })
    }

    /* ------------------------------------------------------ 顶部工具栏 */

    /* 齿轮切换编辑模式：控制工具栏与各项编辑/删除按钮的显隐 */
    function setEditMode(on) {
        document.body.classList.toggle("nv-edit-mode", !!on)
        /* 编辑模式下瓦片要让位给悬浮按钮，列数需要重算 */
        queueCols()
    }

    var gear = $("#nav-gear")
    if (gear) {
        gear.addEventListener("click", function (e) {
            e.stopPropagation()
            setEditMode(!document.body.classList.contains("nv-edit-mode"))
        })
    }

    /* 点击页面空白处退出编辑模式（弹窗与工具条上的点击除外） */
    document.addEventListener("click", function (e) {
        if (!document.body.classList.contains("nv-edit-mode")) return
        if (e.target.closest("#nav-gear, #nav-toolbar, .nv-modal, .nv-tools, .nv-cat-tools")) return
        setEditMode(false)
    })

    var addUrlBtn = $("#nv-add-url")
    if (addUrlBtn) addUrlBtn.addEventListener("click", function () { openLinkModal(null) })

    var addCatBtn = $("#nv-add-cat")
    if (addCatBtn) addCatBtn.addEventListener("click", function () { openCatModal() })

    var exportBtn = $("#nv-export")
    if (exportBtn) {
        exportBtn.addEventListener("click", function () {
            var blob = new Blob([Store.exportJSON()], { type: "application/json" })
            var url = URL.createObjectURL(blob)
            var a = document.createElement("a")
            a.href = url
            a.download = "nav-links-" + new Date().toISOString().slice(0, 10) + ".json"
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            setTimeout(function () { URL.revokeObjectURL(url) }, 1000)
            toast("已导出 JSON 文件")
        })
    }

    var importBtn = $("#nv-import")
    var importFile = $("#nv-import-file")
    if (importBtn && importFile) {
        importBtn.addEventListener("click", function () { importFile.click() })
        importFile.addEventListener("change", function () {
            var file = this.files && this.files[0]
            if (file) readJsonFile(file)
            this.value = ""
        })
    }

    var resetBtn = $("#nv-reset")
    if (resetBtn) {
        resetBtn.addEventListener("click", function () {
            if (!window.confirm("恢复默认设置会清除当前所有分类和网址，确定继续？")) return
            Store.reset()
            toast("已恢复默认设置")
        })
    }

    /* ------------------------------------------------------------ 提示 */

    var toastEl = $("#nv-toast")
    var toastTimer = null

    function toast(msg) {
        if (!toastEl) return
        toastEl.textContent = msg
        toastEl.classList.add("show")
        clearTimeout(toastTimer)
        toastTimer = setTimeout(function () {
            toastEl.classList.remove("show")
        }, TOAST_MS)
    }

    /* ------------------------------------------------------------ 启动 */

    Store.start()
    render()
})()
