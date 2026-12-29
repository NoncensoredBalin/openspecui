const { app, dialog } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const root = fs.mkdtempSync(p.resolve("lab/Связи "));
app.disableHardwareAcceleration();
app.setPath("userData", root);
const paths = ["example-api", "ExampleMobileClient", "analytics"].map((n) =>
  p.join(root, n),
);
paths.forEach((d, i) => {
  fs.mkdirSync(d);
  require("child_process").execFileSync("git", ["init", "-q"], {
    cwd: d,
    windowsHide: true,
  });
  if (i === 2) return;
  const change = p.join(d, "openspec/changes/add-search");
  fs.mkdirSync(change, { recursive: true });
  fs.mkdirSync(p.join(d, "openspec/specs/search"), { recursive: true });
  fs.writeFileSync(p.join(d, "openspec/specs/search/spec.md"), "# Поиск");
  fs.writeFileSync(p.join(change, "design.md"), "# Индекс документов");
  fs.writeFileSync(
    p.join(change, "tasks.md"),
    "## Поиск\n- [x] Описать интерфейс\n- [ ] Добавить фильтры\n- [ ] Проверить результаты\n",
  );
});
dialog.showMessageBoxSync = (_,opts) => opts.message.startsWith("Доверяете") ? 1 : 0;
dialog.showOpenDialog = async () => ({ filePaths: paths });
setTimeout(() => app.exit(1), 300000);
app.once("browser-window-created", (_, win) =>
  win.webContents.once("did-finish-load", async () => {
    win.webContents.setBackgroundThrottling(false);
    try {
      let js = (s) => win.webContents.executeJavaScript(s),
        call = (...args) => js("api.call(..." + JSON.stringify(args) + ")"),
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      let click = (s) =>
        js("document.querySelector(" + JSON.stringify(s) + ").click()");
      const gaps = new Set();
      async function audit(n) {
        const issues = await js(`(() => {
          const scope = document.querySelector("dialog[open]") || document.querySelector(".job-notice") || document;
          // Measure full rows, including offscreen cards normally sized by placeholders.
          const layout = document.createElement('style');
          layout.textContent="section article, details, .lane button {content-visibility: visible !important}";
          document.head.append(layout);
          const controls = [...scope.querySelectorAll("button,select,input:not([type=checkbox]),textarea")].filter(e=>!e.closest("details:not([open])")).map(e=>({e,r:e.getBoundingClientRect()})).filter(o=>o.r.width && o.r.height);
          layout.remove();
          const issues=[];
          for(let [i,{e,r}] of controls.entries()) for(let {e:b,r:s} of controls.slice(i+1)){
            if(e.contains(b)||b.contains(e))continue;
            if(Math.max(r.left-s.right,s.left-r.right,r.top-s.bottom,s.top-r.bottom)<3.9)issues.push([e.title||e.placeholder||e.tagName,b.title||b.placeholder||b.tagName].join(" / "));
          }
          return issues;
        })()`);
        issues.forEach((issue) => gaps.add(n + " " + issue));
      }
      async function capture(n) {
        win.show();
        win.focus();
        await wait(900);
        await audit(n);
        console.log(n, await js("document.querySelectorAll('.edge').length"));
        assert(
          await js(
            "document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth",
          ),
        );
        fs.writeFileSync(
          p.resolve("lab/" + n + ".png"),
          (await win.webContents.capturePage()).toPNG(),
        );
      }
      await wait(300);
      await audit("welcome");
      await js("document.querySelector('dialog').close()");
      await call("add");
      await wait(1100);
      let [a, b, c] = (await call("state")).projects;
      await call("prefs", null, {
        started: true,
        expert: true,
        id: a.id,
        page: "Зависимости",
        hide: true,
      });
      await call("edit", a.id, {
        links: [{ id: b.id, type: "Использует API", desc: "GET /matches" }],
      });
      win.setContentSize(1120, 830);
      await capture("graph");
      await click(".edge");
      await capture("link");
      await js(
        "document.querySelector('.link-form textarea').value='Обновлено'",
      );
      await click(".link-form .primary");
      await wait(350);
      assert.equal(
        (await call("state")).projects[0].links[0].desc,
        "Обновлено",
      );
      await click(".mapbar .primary");
      await js(
        "document.querySelector('.pair label:last-child select').selectedIndex=1",
      );
      await click(".link-form .primary");
      await wait(400);
      assert.equal((await call("state")).projects[0].links.length, 2);
      await click(".maphead button:nth-child(2)");
      await wait(150);
      assert.equal(
        await js("document.querySelectorAll('.link-row').length"),
        2,
      );
      await call("prefs", null, {
        started: true,
        expert: true,
        id: b.id,
        page: "Зависимости",
        theme: "Светлая",
      });
      await call("edit", b.id, { groups: "Клиент" });
      win.setSize(940, 640);
      await capture("small");
      assert.equal(await js("document.querySelectorAll('.edge').length"), 1);
      console.log("graph OK");
      for (const [theme, width] of [
        ["Тёмная", 1280],
        ["Светлая", 940],
      ]) {
        await call("prefs", null, {
          started: true,
          expert: true,
          hide: false,
          theme,
          page: "Обзор",
          id: a.id,
        });
        await call("edit", a.id, { groups: "Система" });
        win.setSize(width, 800);
        await wait(600);
        const visit = async (selector, count, prefix) => {
          for (let index = 0; index < count; index++) {
            if (prefix === "project") {
              const name=["Обзор","Задачи","Изменения","Спецификации","Архитектура","Документация","Зависимости","История","Git","Codex","Заметки","Архив","Настройки"][index];
              await js(`(()=>{
                const name=${JSON.stringify(name)},wide=document.querySelector('.project-tabs').offsetWidth>0;
                if(wide===!!document.querySelector('.jump').offsetWidth)throw Error('Двойная навигация');
                const button=[...document.querySelectorAll('.project-tabs button')].find(b=>b.textContent===name);
                if(wide&&button)return button.click();
                const menu=document.querySelector(wide?'.more-sections':'.jump');
                menu.value=name;
                menu.dispatchEvent(new Event('change'));
              })()`);
              assert.equal(await js("document.querySelector('section').dataset.page"),name);
            }
            else if(index===4) await click("#actions button:nth-child(2)");
            else if(index===5) await click("aside > .nav:last-child");
            else
              await js(
                `document.querySelectorAll('${selector}')[${index}].click()`,
              );
            await wait(270);
            await audit(width + prefix + index);
            if (prefix === "project" && index === 2) {
              await click("section details summary");
              await wait(180);
              await audit(width + "advanced");
              await click("section details summary");
              await click("section details:nth-of-type(2) summary");
              await audit(width + "stores");
              await click("section details:nth-of-type(2) summary");
              await js("[...document.querySelectorAll('section button')].find(b=>b.textContent.includes('Новое изменение')).click()");
              assert(await js("document.querySelectorAll('dialog[open] input').length===2"));
              await js("document.querySelector('dialog').close()");
            }
            if(prefix==="project"&&index===9){
              assert.equal(await js("document.querySelectorAll('.prompts button').length"),16);
              await capture("codex-"+width);
              const visibleActions=()=>js("[...document.querySelectorAll('.prompts button')].filter(b=>b.checkVisibility({contentVisibilityAuto:true})&&!b.closest('details:not([open])')).length");
              assert.equal(await visibleActions(),6);
              await js("document.querySelectorAll('section details').forEach(e=>e.open=true)");
              assert.equal(await visibleActions(),16);
              await audit(width+"all-prompts");
            }
            if (prefix === "project" && [1, 5, 9].includes(index)) {
              await click(
                { 1: ".lane button", 5: ".doc-link", 9: ".prompts button" }[
                  index
                ],
              );
              await wait(450);
              assert(await js("!!document.querySelector('dialog[open]')"));
              await audit(width + "dialog" + index);
              await js("document.querySelector('dialog').close()");
            }
            assert(
              await js(
                "document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth && document.querySelector('header').scrollWidth<=document.querySelector('header').clientWidth",
              ),
              prefix + index,
            );
            fs.writeFileSync(
              p.resolve("lab/" + width + prefix + index + ".png"),
              (await win.webContents.capturePage()).toPNG(),
            );
          }
        };
        if(width===940)await js("document.querySelector('aside').style.width='290px'");
        assert.equal(await js("!!document.querySelector('.jump').offsetWidth"),width===940);
        await visit(".project-tabs button", 13, "project");
        await js("document.querySelector('aside').style.removeProperty('width')");
        await visit("aside > .nav", 6, "global");
        await click("aside .nav:nth-of-type(2)");
        await wait(300);
        assert.equal(
          await js("document.querySelectorAll('.board-filters select').length"),
          2,
        );
        const choose = async (index, value) => {
          await js(
            `{const e=document.querySelectorAll('.board-filters select')[${index}];e.value=${JSON.stringify(String(value))};e.dispatchEvent(new Event('change'))}`,
          );
          await wait(250);
        };
        await choose(0, b.id);
        assert.equal(
          await js("document.querySelectorAll('.lane button').length"),
          3,
        );
        assert(
          !(await js(
            "document.querySelector('.board').textContent.includes('example-api')",
          )),
        );
        await choose(1, "Запланировано");
        assert.equal(
          await js("document.querySelectorAll('.lane button').length"),
          2,
        );
        await capture("tasks-" + width);
        await click(".lane input");
        await audit("bulk" + width);
        await click(".bulk-actions button:nth-of-type(2)");
        assert(
          await js("document.querySelector('dialog[open] .primary').disabled"),
        );
        await js("document.querySelector('dialog').close()");
        await click(".bulk-actions button:last-child");
        assert(await js("document.querySelector('.bulk-actions').hidden"));
        await choose(1, "Все статусы");
        await choose(0, "");
        assert.equal(
          await js("document.querySelectorAll('.lane button').length"),
          6,
        );
      }
      await click("aside .nav");
      await wait(400);
      await click(".project-card .setup");
      await capture("setup-preview");
      assert(
        await js(
          "document.querySelector('dialog').textContent.includes('analytics')",
        ),
      );
      await click("dialog button");
      assert(!fs.existsSync(p.join(paths[2], "openspec")));
      await click("aside .nav:nth-of-type(3)");
      await capture("setup-map");
      await click(".setup-panel .setup");
      await wait(400);
      await click("dialog .primary");
      for (
        let i = 0;
        i < 60 &&
        !(await call("state")).projects.find((x) => x.id === c.id).info?.os;
        i++
      )
        await wait(500);
      assert(fs.existsSync(p.join(paths[2], "openspec/specs")));
      assert((await call("state")).projects.find((x) => x.id === c.id).info.os);
      assert(
        await js(
          "!document.querySelector('dialog').open && document.querySelector('section').dataset.page==='Зависимости'",
        ),
      );
      assert(
        await js(
          "document.querySelectorAll('.job-notice').length===1 && document.querySelector('.job-notice[data-state=done]').textContent.includes('analytics')",
        ),
      );
      await capture("job-done");
      await click(".job-notice .row:last-child button");
      assert(
        await js(
          "document.activeElement.id.startsWith('job-') && document.querySelector('section').dataset.page==='Операции'",
        ),
      );
      await click("aside .nav");
      await wait(350);
      await js(
        "[...document.querySelectorAll('.project-card button')].find(e=>e.textContent==='Проверить').click()",
      );
      for (
        let i = 0;
        i < 60 &&
        !(await js(
          "document.querySelector('.job-notice:not([data-state=busy])')!==null",
        ));
        i++
      )
        await wait(250);
      assert(
        await js(
          "document.querySelector('section').dataset.page==='Обзор' && document.querySelector('.job-notice').textContent.includes('Проверить')",
        ),
      );
      await js("document.querySelector('header input').focus()");
      await wait(12500);
      assert(await js("!document.querySelector('.job-notice')"));
      console.log("sections and init OK", JSON.stringify([...gaps]));
      assert.equal(gaps.size, 0);
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  }),
);
require("./main");
