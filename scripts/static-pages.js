/**
 * Vite build plugin: makes every route a real, indexable page on GitHub Pages.
 *
 * GitHub Pages has no server rewrites. The usual SPA trick (a 404.html that redirects)
 * serves deep links with HTTP 404, which Google refuses to index. Instead, after the build
 * this writes one HTML file per route (build/work/<slug>/index.html, build/playground/…),
 * each served with 200 and carrying its own title, description, canonical and og:* tags.
 * React (BrowserRouter) then takes over in the browser as usual.
 *
 * Also:
 *  - writes each page's real text and links into its #root (pre-rendered content), so the
 *    pages can be discovered and indexed without JavaScript; React replaces it on load
 *  - adds schema.org JSON-LD (Person, Organization, WebSite, ProfilePage) to every page
 *  - build/404.html: the same app shell (React shows the 404 page), marked noindex
 *  - build/sitemap.xml: every route, generated from the same list
 *
 * Routes come from src/data/profile.json, so a new case study is picked up automatically.
 */
import fs from 'node:fs'
import path from 'node:path'

export const SITE = 'https://samarthpal.github.io'

const esc = value =>
  String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// ── pre-rendered page content ────────────────────────────────────────────────
// Real text + plain <a href> links written into each page's #root, so crawlers that don't run
// JavaScript (and Google's first pass, before it renders) see unique content and can discover
// every case study. React replaces it on load; index.html hides it the moment JS starts, so
// visitors never see it. It carries the same information the app shows, nothing extra.

const workUrl = w => `/work/${w.slug}/`
const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`

function homeBody(profile) {
  const work = profile.work
    .map(w => `<a href="${workUrl(w)}">${esc(w.name)}</a>: ${esc(w.industry)}. ${esc(w.summary)}`)
  const experience = profile.experience.map(x => `<strong>${esc(x.title)}</strong>, ${esc(x.org)}. ${esc(x.detail)}`)
  const skills = profile.skills.map(g => `<strong>${esc(g.group)}:</strong> ${esc(g.items.map(i => i.name).join(', '))}`)
  const socials = profile.socials.map(s => `<a href="${s.url}" rel="me">${esc(s.label)}</a>`).join(' · ')
  return `
      <main data-prerender>
        <h1>${esc(profile.shortName)}</h1>
        <p>${esc(profile.role)} at <a href="${profile.companyUrl}">${esc(profile.company)}</a> · ${esc(profile.location)}</p>
        <p>${esc(profile.tagline)}</p>
        <h2>About</h2>
        ${profile.bio.map(p => `<p>${esc(p)}</p>`).join('')}
        <h2>Selected work</h2>
        ${list(work)}
        <h2>Experience</h2>
        ${list(experience)}
        <h2>Toolbox</h2>
        ${list(skills)}
        <h2>Contact</h2>
        <p><a href="mailto:${profile.contact.email}">${esc(profile.contact.email)}</a> · ${socials}</p>
        <p><a href="/resume.pdf">Resume (PDF)</a> · <a href="/playground/">Lab</a></p>
      </main>`
}

function workBody(profile, w) {
  const others = profile.work.filter(o => o.slug !== w.slug).map(o => `<a href="${workUrl(o)}">${esc(o.name)}</a>`)
  return `
      <main data-prerender>
        <p><a href="/">${esc(profile.shortName)}</a> · ${esc(profile.role)}, ${esc(profile.company)}</p>
        <h1>${esc(w.name)}</h1>
        <p>${esc(w.summary)}</p>
        <p>Client: ${esc(w.client)} · Industry: ${esc(w.industry)} · Status: ${esc(w.status)} · ${esc(w.company)}</p>
        <h2>The challenge</h2>
        <p>${esc(w.challenge)}</p>
        <h2>What we built</h2>
        <p>${esc(w.solution)}</p>
        ${w.modules?.length ? `<h2>Modules</h2>${list(w.modules.map(esc))}` : ''}
        <h2>Stack</h2>
        <p>${esc(w.stack.join(', '))}</p>
        ${w.url ? `<p><a href="${w.url}">Visit the live site</a></p>` : ''}
        <h2>More case studies</h2>
        ${list(others)}
      </main>`
}

function labBody(profile) {
  return `
      <main data-prerender>
        <p><a href="/">${esc(profile.shortName)}</a></p>
        <h1>The lab</h1>
        <p>Small interactive toys built with Canvas 2D and JavaScript by ${esc(profile.shortName)}.</p>
        ${list([
          '<strong>ASCII Studio</strong>: renders a photo as ASCII, pixel art or a photo, with your own image.',
          '<strong>Bug Squash</strong>: a 30-second 8-bit game with synthesized sound.',
          '<strong>Terminal</strong>: the whole portfolio as a command line.'
        ])}
      </main>`
}

/** Puts pre-rendered content inside <div id="root"> (React's createRoot replaces it). */
const withBody = (html, body) => html.replace('<div id="root"></div>', `<div id="root">${body}\n    </div>`)

/** Every indexable route, with the meta and content it should ship. Keep in sync with src/pages/routes.jsx. */
export function pagesFrom(profile) {
  return [
    { route: '/', priority: '1.0', body: homeBody(profile) }, // keeps index.html's own meta
    {
      route: '/playground/',
      priority: '0.5',
      title: `Lab — ${profile.shortName}`,
      description: `ASCII Studio, Bug Squash and a portfolio terminal: small toys by ${profile.shortName}.`,
      body: labBody(profile)
    },
    ...profile.work.map(w => ({
      route: workUrl(w),
      priority: '0.8',
      title: `${w.name} — ${profile.shortName}`,
      description: `${w.summary} A ${w.company} case study.`,
      body: workBody(profile, w)
    }))
  ]
}

const replaceAttr = (html, pattern, value) => html.replace(pattern, (_, before, after) => before + esc(value) + after)

/** Rewrites the page-specific tags of the built index.html. */
function withMeta(html, { url, title, description }) {
  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
  out = replaceAttr(out, /(<meta\s+name="title"\s+content=")[^"]*(")/, title)
  out = replaceAttr(out, /(<meta\s+property="og:title"\s+content=")[^"]*(")/, title)
  out = replaceAttr(out, /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/, title)
  out = replaceAttr(out, /(<meta\s+name="description"\s+content=")[^"]*(")/, description)
  out = replaceAttr(out, /(<meta\s+property="og:description"\s+content=")[^"]*(")/, description)
  out = replaceAttr(out, /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, description)
  out = replaceAttr(out, /(<link\s+rel="canonical"\s+href=")[^"]*(")/, url)
  out = replaceAttr(out, /(<meta\s+property="og:url"\s+content=")[^"]*(")/, url)
  return out
}

/**
 * schema.org JSON-LD that tells search engines who this site is about, so they can tie the
 * site, LinkedIn, GitHub and the company together as one person (the input for name
 * knowledge panels). Everything comes from profile.json.
 * @param {object} profile
 * @param {string|null} photoUrl  absolute URL of the portrait in the build
 */
function structuredData(profile, photoUrl) {
  const person = `${SITE}/#person`
  const company = `${SITE}/#daemonhive`
  const dit = profile.education.find(e => /Institute/.test(e.school))
  const graph = [
    {
      '@type': 'ProfilePage',
      '@id': `${SITE}/#profile`,
      url: `${SITE}/`,
      name: `${profile.shortName} — ${profile.role}, ${profile.company}`,
      mainEntity: { '@id': person },
      dateModified: new Date().toISOString()
    },
    {
      '@type': 'Person',
      '@id': person,
      name: profile.name,
      alternateName: profile.shortName,
      givenName: profile.firstName,
      familyName: profile.lastName,
      url: `${SITE}/`,
      ...(photoUrl ? { image: photoUrl } : {}),
      jobTitle: profile.role,
      description: profile.summary,
      worksFor: { '@id': company },
      email: `mailto:${profile.contact.email}`,
      address: { '@type': 'PostalAddress', addressLocality: 'Moradabad', addressRegion: 'Uttar Pradesh', addressCountry: 'IN' },
      ...(dit ? { alumniOf: { '@type': 'CollegeOrUniversity', name: dit.school.split(',')[0] } } : {}),
      knowsAbout: profile.skills.flatMap(g => g.items.filter(i => i.rarity === 'legendary').map(i => i.name.replace(/\s*\(.*\)/, ''))),
      sameAs: profile.socials.map(s => s.url)
    },
    {
      '@type': 'Organization',
      '@id': company,
      name: profile.company,
      url: profile.companyUrl,
      ...(profile.companyLogo ? { logo: profile.companyLogo } : {}),
      founder: { '@id': person }
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE}/#website`,
      url: `${SITE}/`,
      // the site name Google shows above the URL in results (instead of "GitHub")
      name: profile.shortName,
      alternateName: [profile.name, `${profile.shortName} — Portfolio`],
      publisher: { '@id': person }
    }
  ]
  // "<" escaped so the JSON can never close the <script> tag early
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')
  return `<script type="application/ld+json">${json}</script>`
}

/** Site path of the hashed portrait Vite emitted (/assets/samarth-pal-*.jpeg), if any. */
function findPhoto(outDir) {
  try {
    const file = fs.readdirSync(path.join(outDir, 'assets')).find(f => /^samarth-pal-.*\.(jpe?g|png|webp)$/.test(f))
    return file ? `/assets/${file}` : null
  } catch {
    return null
  }
}

/** Sitemap with an image entry for the portrait on the home page, so Google Images can find it. */
function sitemap(pages, photoUrl) {
  const today = new Date().toISOString().slice(0, 10)
  const urls = pages
    .map(p => {
      const image = p.route === '/' && photoUrl ? `\n    <image:image>\n      <image:loc>${photoUrl}</image:loc>\n    </image:image>` : ''
      return `  <url>\n    <loc>${SITE}${p.route}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${p.priority}</priority>${image}\n  </url>`
    })
    .join('\n')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
    `${urls}\n</urlset>\n`
  )
}

/**
 * @param {{ outDir: string, profilePath: string }} options
 */
export default function staticPages({ outDir, profilePath }) {
  return {
    name: 'static-pages',
    apply: 'build',
    closeBundle() {
      const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'))
      const photoPath = findPhoto(outDir)
      const photoUrl = photoPath ? SITE + photoPath : null
      // every page carries the same structured data about who the site belongs to
      const shell = fs
        .readFileSync(path.join(outDir, 'index.html'), 'utf8')
        .replace('</head>', `    ${structuredData(profile, photoUrl)}\n  </head>`)
      const pages = pagesFrom(profile)
      const home = pages.find(p => p.route === '/')

      // home: the hero photo is an <img> above the fold, so fetch it early
      const preload = photoPath ? `    <link rel="preload" as="image" href="${photoPath}" fetchpriority="high" />\n  </head>` : '</head>'
      fs.writeFileSync(path.join(outDir, 'index.html'), withBody(shell.replace('</head>', preload), home.body))

      for (const page of pages) {
        if (page.route === '/') continue
        const dir = path.join(outDir, page.route)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'index.html'), withBody(withMeta(shell, { ...page, url: SITE + page.route }), page.body))
      }

      // Unknown URLs: GitHub Pages serves 404.html (status 404). Same app → React shows the 404 page.
      fs.writeFileSync(
        path.join(outDir, '404.html'),
        shell.replace(/<meta\s+name="robots"\s+content="[^"]*"\s*\/>/, '<meta name="robots" content="noindex" />')
      )

      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap(pages, photoUrl))
      console.log(`static-pages: wrote ${pages.length - 1} route pages, 404.html and sitemap.xml (${pages.length} urls)`)
    }
  }
}
