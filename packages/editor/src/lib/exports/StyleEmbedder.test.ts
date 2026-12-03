import { afterEach, describe, expect, it, vi } from 'vitest'
import { StyleEmbedder } from './StyleEmbedder'

function createStyleMap(entries: Record<string, string>): StylePropertyMapReadOnly {
	const map = new Map(Object.entries(entries))
	const entriesIter = () =>
		Array.from(
			map.entries(),
			([k, v]) => [k, [{ toString: () => v } as CSSStyleValue]] as [string, CSSStyleValue[]]
		).values()

	return {
		size: map.size,
		get: (prop: string) => {
			const val = map.get(prop)
			return val !== undefined ? ({ toString: () => val } as CSSStyleValue) : undefined
		},
		getAll: () => [],
		has: (prop: string) => map.has(prop),
		keys: () => map.keys(),
		values: () =>
			Array.from(map.values(), (v) => ({ toString: () => v }) as CSSStyleValue).values(),
		entries: entriesIter,
		forEach: () => {},
		[Symbol.iterator]: entriesIter,
	} as unknown as StylePropertyMapReadOnly
}

function createCssStyleDeclaration(entries: Record<string, string>): CSSStyleDeclaration {
	const keys = Object.keys(entries)
	const decl: Record<string, unknown> = {
		color: entries['color'] ?? '',
		getPropertyValue: (prop: string) => entries[prop] ?? '',
	}
	for (const key of keys) {
		decl[key] = entries[key]
	}
	return decl as unknown as CSSStyleDeclaration
}

describe('StyleEmbedder', () => {
	const originalComputedStyleMap = Element.prototype.computedStyleMap

	afterEach(() => {
		vi.restoreAllMocks()
		if (originalComputedStyleMap) {
			Element.prototype.computedStyleMap = originalComputedStyleMap
		} else {
			delete (Element.prototype as any).computedStyleMap
		}
		document.body.innerHTML = ''
	})

	it('preserves inherited properties reset to their tag default when computedStyleMap is used', () => {
		const root = document.createElement('div')
		const p = document.createElement('p')
		const mark = document.createElement('mark')
		const nestedSpan = document.createElement('span')
		const resetSpan = document.createElement('span')
		mark.appendChild(nestedSpan)
		p.appendChild(mark)
		p.appendChild(resetSpan)
		root.appendChild(p)
		document.body.appendChild(root)

		const defaultMapByTag: Record<string, Record<string, string>> = {
			div: {
				display: 'block',
				'padding-top': '0px',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
				'font-weight': '400',
				'font-variant-numeric': 'normal',
			},
			p: {
				display: 'block',
				'padding-top': '0px',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
				'font-weight': '400',
				'font-variant-numeric': 'normal',
			},
			mark: {
				display: 'inline',
				'padding-top': '0px',
				'background-color': 'rgb(255, 255, 0)',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
				'font-weight': '400',
				'font-variant-numeric': 'normal',
			},
			span: {
				display: 'inline',
				'padding-top': '0px',
				'background-color': 'rgba(0, 0, 0, 0)',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
				'font-weight': '400',
				'font-variant-numeric': 'normal',
			},
		}

		const liveStyles = new Map<Element, Record<string, string>>([
			[
				root,
				{
					display: 'flex',
					'padding-top': '16px',
					'background-color': 'rgb(240, 240, 240)',
					color: 'rgb(255, 0, 0)',
					'text-shadow': '0px 0px 2px rgb(255, 255, 255)',
					'font-weight': '700',
					'font-variant-numeric': 'tabular-nums',
				},
			],
			[
				p,
				{
					display: 'block',
					'padding-top': '0px',
					'background-color': 'rgba(0, 0, 0, 0)',
					color: 'rgb(255, 0, 0)',
					'text-shadow': '0px 0px 2px rgb(255, 255, 255)',
					'font-weight': '700',
					'font-variant-numeric': 'tabular-nums',
				},
			],
			[
				mark,
				{
					display: 'inline',
					'padding-top': '0px',
					'background-color': 'rgb(253, 221, 0)',
					color: 'rgb(255, 0, 0)',
					// Reset to tag default ('none') while parent has text-shadow
					'text-shadow': 'none',
					'font-weight': '700',
					'font-variant-numeric': 'tabular-nums',
				},
			],
			[
				nestedSpan,
				{
					display: 'inline',
					'padding-top': '0px',
					'background-color': 'rgba(0, 0, 0, 0)',
					color: 'rgb(255, 0, 0)',
					// Same as nearest ancestor (mark), so this can be omitted
					'text-shadow': 'none',
					'font-weight': '700',
					'font-variant-numeric': 'tabular-nums',
				},
			],
			[
				resetSpan,
				{
					display: 'inline',
					'padding-top': '0px',
					'background-color': 'rgba(0, 0, 0, 0)',
					// Reset inherited properties to their tag defaults while parent differs
					color: 'rgb(0, 0, 0)',
					'text-shadow': '0px 0px 2px rgb(255, 255, 255)',
					'font-weight': '400',
					'font-variant-numeric': 'normal',
				},
			],
		])

		const getStyleMapForElement = function (this: Element) {
			const entries = liveStyles.get(this) ?? defaultMapByTag[this.tagName.toLowerCase()] ?? {}
			return createStyleMap(entries)
		}
		Element.prototype.computedStyleMap = getStyleMapForElement

		const origAppendChild = document.body.appendChild.bind(document.body)
		vi.spyOn(document.body, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
			const res = origAppendChild(node)
			if (node instanceof HTMLIFrameElement && node.contentWindow) {
				;(node.contentWindow as unknown as typeof globalThis).Element.prototype.computedStyleMap =
					getStyleMapForElement
			}
			return res
		})

		const embedder = new StyleEmbedder(root)
		try {
			embedder.readRootElementStyles(root)
			embedder.embedStyles()

			// <mark> resets text-shadow to 'none', overriding the inherited shadow from root/p
			expect(mark.style.getPropertyValue('text-shadow')).toBe('none')
			// <mark> also preserves color because mark has UA color styling
			expect(mark.style.getPropertyValue('color')).toBe('rgb(255, 0, 0)')
			// Non-inherited defaults (display, padding-top) are still omitted
			expect(mark.style.getPropertyValue('display')).toBe('')
			expect(mark.style.getPropertyValue('padding-top')).toBe('')
			expect(p.style.getPropertyValue('display')).toBe('')
			expect(p.style.getPropertyValue('padding-top')).toBe('')

			// Grandchild inside <mark> inherits text-shadow: none from <mark>
			expect(nestedSpan.style.getPropertyValue('text-shadow')).toBe('')

			// Sibling <span> resetting color, font-weight, and font-variant-numeric to defaults preserves them
			expect(resetSpan.style.getPropertyValue('color')).toBe('rgb(0, 0, 0)')
			expect(resetSpan.style.getPropertyValue('font-weight')).toBe('400')
			expect(resetSpan.style.getPropertyValue('font-variant-numeric')).toBe('normal')
			// Non-inherited defaults remain omitted on resetSpan
			expect(resetSpan.style.getPropertyValue('display')).toBe('')
			expect(resetSpan.style.getPropertyValue('padding-top')).toBe('')
			expect(resetSpan.style.getPropertyValue('background-color')).toBe('')
		} finally {
			embedder.dispose()
		}
	})

	it('preserves inherited properties reset to their tag default when getComputedStyle is used', () => {
		delete (Element.prototype as any).computedStyleMap

		const root = document.createElement('div')
		const mark = document.createElement('mark')
		const resetSpan = document.createElement('span')
		root.appendChild(mark)
		root.appendChild(resetSpan)
		document.body.appendChild(root)

		const defaultByTag: Record<string, Record<string, string>> = {
			div: {
				display: 'block',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
			},
			mark: {
				display: 'inline',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
			},
			span: {
				display: 'inline',
				color: 'rgb(0, 0, 0)',
				'text-shadow': 'none',
			},
		}

		const liveStyles = new Map<Element, Record<string, string>>([
			[
				root,
				{
					display: 'flex',
					color: 'rgb(255, 0, 0)',
					'text-shadow': '0px 0px 2px rgb(255, 255, 255)',
				},
			],
			[
				mark,
				{
					display: 'inline',
					color: 'rgb(255, 0, 0)',
					'text-shadow': 'none',
				},
			],
			[
				resetSpan,
				{
					display: 'inline',
					color: 'rgb(0, 0, 0)',
					'text-shadow': '0px 0px 2px rgb(255, 255, 255)',
				},
			],
		])

		vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
			if (pseudo) return createCssStyleDeclaration({ content: 'none' })
			const entries = liveStyles.get(el)
			if (entries) return createCssStyleDeclaration(entries)
			return createCssStyleDeclaration({})
		})

		const embedder = new StyleEmbedder(root)
		try {
			const origAppendChild = document.body.appendChild.bind(document.body)
			vi.spyOn(document.body, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
				const res = origAppendChild(node)
				if (node instanceof HTMLIFrameElement && node.contentWindow) {
					const frameWin = node.contentWindow
					vi.spyOn(frameWin, 'getComputedStyle').mockImplementation((el, pseudo) => {
						if (pseudo) return createCssStyleDeclaration({ content: 'none' })
						const defaults = defaultByTag[el.tagName.toLowerCase()]
						if (defaults) return createCssStyleDeclaration(defaults)
						return createCssStyleDeclaration({})
					})
				}
				return res
			})

			embedder.readRootElementStyles(root)
			embedder.embedStyles()

			expect(mark.style.getPropertyValue('text-shadow')).toBe('none')
			expect(mark.style.getPropertyValue('display')).toBe('')
			expect(resetSpan.style.getPropertyValue('color')).toBe('rgb(0, 0, 0)')
			expect(resetSpan.style.getPropertyValue('display')).toBe('')
		} finally {
			embedder.dispose()
		}
	})

	it('omits inherited defaults when the parent has the same default value', () => {
		const root = document.createElement('div')
		const mark = document.createElement('mark')
		root.appendChild(mark)
		document.body.appendChild(root)

		const defaults: Record<string, string> = {
			display: 'block',
			color: 'rgb(0, 0, 0)',
			'text-shadow': 'none',
			'font-weight': '400',
		}

		const getStyleMapForElement = () => createStyleMap(defaults)
		Element.prototype.computedStyleMap = getStyleMapForElement
		const origAppendChild = document.body.appendChild.bind(document.body)
		vi.spyOn(document.body, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
			const res = origAppendChild(node)
			if (node instanceof HTMLIFrameElement && node.contentWindow) {
				;(node.contentWindow as unknown as typeof globalThis).Element.prototype.computedStyleMap =
					getStyleMapForElement
			}
			return res
		})

		const embedder = new StyleEmbedder(root)
		try {
			embedder.readRootElementStyles(root)
			embedder.embedStyles()

			expect(mark.style.getPropertyValue('text-shadow')).toBe('')
			expect(mark.style.getPropertyValue('color')).toBe('')
			expect(mark.style.getPropertyValue('font-weight')).toBe('')
		} finally {
			embedder.dispose()
		}
	})
})
