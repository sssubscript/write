import { expect, test } from "@playwright/test";
import { openFreshDraft } from "./helpers";

// Write's stylesheet is injected into a host page's <head> when embedded, so a
// host element outside the editor that happens to share one of Write's class
// names must keep the browser's default styling.
test("Write's styles leave host elements that share its class names alone", async ({ page }) => {
  await openFreshDraft(page);

  const restyled = await page.evaluate(async () => {
    const classNames = new Set<string>();
    const collect = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSStyleRule) {
          for (const match of rule.selectorText.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
            classNames.add(match[1]);
          }
        }
        if ("cssRules" in rule) collect((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      // Cross-origin sheets (web fonts) are not readable and are not Write's.
      if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
      collect(sheet.cssRules);
    }
    classNames.delete("subscript-write");

    const markup = [...classNames]
      .map((name) => `<div class="${name}">host</div><p class="${name}">host</p>`)
      .join("");
    const hostRoot = document.createElement("section");
    hostRoot.innerHTML = markup;
    document.body.append(hostRoot);

    const unstyled = document.createElement("iframe");
    unstyled.srcdoc = `<!doctype html><body>${markup}</body>`;
    await new Promise((resolve) => {
      unstyled.onload = resolve;
      document.body.append(unstyled);
    });
    const baselineElements = unstyled.contentDocument!.body.children;

    const properties = [
      "display",
      "position",
      "margin-top",
      "margin-bottom",
      "padding-top",
      "padding-left",
      "background-color",
      "color",
      "font-family",
      "font-size",
      "border-top-width",
      "box-sizing",
    ];
    const differences: string[] = [];
    Array.from(hostRoot.children).forEach((element, index) => {
      const actual = getComputedStyle(element);
      const expected = unstyled.contentWindow!.getComputedStyle(baselineElements[index]);
      for (const property of properties) {
        const [got, want] = [
          actual.getPropertyValue(property),
          expected.getPropertyValue(property),
        ];
        if (got !== want) {
          differences.push(`${element.tagName.toLowerCase()}.${element.className} ${property}`);
        }
      }
    });
    return { checked: classNames.size, differences };
  });

  expect(restyled.checked).toBeGreaterThan(100);
  expect(restyled.differences).toEqual([]);
  // Write's own root and top bar are still styled.
  await expect(page.locator(".app-shell")).toHaveCSS("display", "grid");
  await expect(page.locator(".subscript-write .topbar")).toHaveCSS("display", "grid");
});
