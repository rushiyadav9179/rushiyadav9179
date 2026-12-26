// Node.js 20+. No packages, personal access tokens, or third-party services.
import { writeFile, rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const day = 86_400_000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const shortDate = date => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', timeZone: 'UTC'
}).format(new Date(date + 'T00:00:00Z'));

const query = `query Profile($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

export async function loadCalendar(login, token, request = fetch) {
  if (!login || !token) throw new Error('Set GITHUB_REPOSITORY_OWNER and GH_TOKEN.');
  const res = await request('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Content-Type': 'application/json',
      'User-Agent': 'github-profile-activity'
    },
    body: JSON.stringify({ query, variables: { login } }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!res.ok) throw new Error('GitHub API returned HTTP ' + res.status);
  const body = await res.json();
  if (body.errors?.length) throw new Error('GitHub GraphQL error: ' + body.errors[0].message);
  const weeks = body.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!Array.isArray(weeks)) throw new Error('Missing contribution calendar.');
  return weeks.flatMap(week => week.contributionDays);
}

// Exclude the partial UTC day. Missing data must never become a fake zero.
export function summarize(calendar, now = Date.now()) {
  const end = Math.floor(now / day) * day;
  const counts = new Map(calendar.map(entry => [entry.date, entry.contributionCount]));
  const days = Array.from({length: 84}, (_, i) => {
    const date = iso(end - (84 - i) * day);
    const count = counts.get(date);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid count for ' + date);
    return {date, count};
  });
  const weeks = Array.from({length: 12}, (_, i) => {
    const slice = days.slice(i * 7, i * 7 + 7);
    return {
      start: slice[0].date, end: slice[6].date,
      total: slice.reduce((sum, d) => sum + d.count, 0)
    };
  });
  return {
    weeks, total: weeks.reduce((sum, w) => sum + w.total, 0),
    active: days.filter(d => d.count > 0).length
  };
}

export function render({weeks, total, active}) {
  const max = Math.max(1, ...weeks.map(w => w.total));
  const first = weeks[0].start;
  const last = weeks.at(-1).end;
  const bars = weeks.map(({total: count, start, end}, index) => {
    const x = 356 + index * 48;
    const height = Math.round(count / max * 98);
    const label = count ? `<text x="${x+15}" y="${166-height}" text-anchor="middle" font-size="16" fill="#deefff">${count}</text>` : '';
    return `<g>
      <title>${start} to ${end}: ${count} contributions</title>
      <rect x="${x}" y="76" width="30" height="98" rx="4" fill="#122946"/>
      <rect class="bar" x="${x}" y="${174-height}" width="30" height="${height}" rx="4" fill="url(#blue)" style="animation-delay:${index*45}ms"/>
      ${label}
    </g>`;
  }).join('\n    ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="220" viewBox="0 0 960 220" role="img" aria-labelledby="title desc">
  <title id="title">GitHub contributions by week, ${first} to ${last}</title>
  <desc id="desc">${total} contributions on ${active} of 84 days. Weekly counts from oldest to newest: ${weeks.map(w=>w.total).join(', ')}.</desc>
  <defs>
    <linearGradient id="blue" x2="0" y2="1">
      <stop stop-color="#93deff"/><stop offset="1" stop-color="#246cee"/>
    </linearGradient>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M32 0H0V32" stroke="#163660" opacity=".55" fill="none"/>
    </pattern>
  </defs>
  <style>
    @keyframes rise {from {transform:scaleY(0)} to {transform:scaleY(1)}}
    @media (prefers-reduced-motion:no-preference) {
      .bar {transform-origin:0 174px; animation:rise .55s ease-out both}
    }
  </style>
  <rect x="1" y="1" width="958" height="218" rx="10" fill="#08182c" stroke="#2d517e" stroke-width="2"/>
  <rect width="960" height="220" rx="10" fill="url(#grid)"/>
  <g font-family="Arial, Helvetica, sans-serif" fill="#e9f6ff">
    <text x="31" y="43" font-weight="bold" font-size="25">GitHub activity</text>
    <text x="29" y="113" font-size="59" font-weight="bold">${total}</text>
    <text x="32" y="144" font-size="21" fill="#87c7ff">contributions in 12 weeks</text>
    <text x="32" y="190" font-size="20" fill="#b2cce7">${active} active days out of 84</text>
    <path d="M320 25V195" stroke="#284769"/>
    <text x="355" y="37" font-size="18" fill="#bad9ff">Weekly contributions</text>
    <path d="M902 39L918 23M905 23H918V36" stroke="#86c9ff" stroke-width="2" fill="none"/>
    ${bars}
    <text x="356" y="201" fill="#bad9ff" font-size="17">${shortDate(first)} ${first.slice(0,4)}</text>
    <text x="914" y="201" fill="#bad9ff" font-size="17" text-anchor="end">${shortDate(last)} ${last.slice(0,4)}</text>
  </g>
</svg>\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const days = await loadCalendar(process.env.GITHUB_REPOSITORY_OWNER, process.env.GH_TOKEN);
  const svg = render(summarize(days));
  const path = 'assets/blueprint/activity.svg';
  await writeFile(path + '.tmp', svg, 'utf8');
  await rename(path + '.tmp', path);
}
