/**
 * `kit records`: the verified records of each stack in the order the choosing
 * rules in docs/records/README.md give, for a new project. Read-only: it reads
 * the kit's record files and, with `--remote`, asks the advisory databases.
 *
 * Choosing order:
 * 1. Superseded records are not candidates; they are listed apart.
 * 2. Records with a known critical defect come after records without one.
 * 3. Then by level, a matching `usedFor`, the newer date, more successes.
 */

const { loadStacks, indexRecords, resolveRecordsDir, LEVEL_RANK } = require('./check-versions');
const { defectLookup, hasCritical } = require('./defects');

function sameKind(a, b) {
  if (!a || !b) return false;
  const norm = (x) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  return norm(a).startsWith(norm(b)) || norm(b).startsWith(norm(a));
}

function compareCandidates(a, b, usedFor) {
  const critical = Number(a.critical) - Number(b.critical);
  if (critical) return critical;
  const level = LEVEL_RANK[b.record.level] - LEVEL_RANK[a.record.level];
  if (level) return level;
  if (usedFor) {
    const kind =
      Number(sameKind(b.record.usedFor, usedFor)) - Number(sameKind(a.record.usedFor, usedFor));
    if (kind) return kind;
  }
  if (a.record.date !== b.record.date) return a.record.date > b.record.date ? -1 : 1;
  if (a.record.successes !== b.record.successes) return b.record.successes - a.record.successes;
  return a.record.id < b.record.id ? -1 : 1;
}

/** { stacks: [{ stack, title, candidates, superseded }], defectsChecked, notes } */
function listRecords(options = {}) {
  const notes = [];
  let stacks = loadStacks(options, notes);
  const index = indexRecords(stacks, notes);
  if (options.stack) {
    stacks = stacks.filter((s) => s.stack === options.stack);
    if (!stacks.length) notes.push(`no stack named "${options.stack}"`);
  }
  const defects = defectLookup(
    resolveRecordsDir(options),
    stacks.flatMap((s) => s.records),
    options.remote,
    notes,
  );
  const summary = (record) => ({
    id: record.id,
    level: record.level,
    date: record.date,
    usedFor: record.usedFor || null,
    successes: Array.isArray(record.successes) ? record.successes.length : 0,
    recommendation:
      record.recommendation && typeof record.recommendation === 'object'
        ? record.recommendation
        : null,
    status: index.status(record),
    reason: typeof record.reason === 'string' ? record.reason : null,
    supersededBy: index.status(record) === 'superseded' ? record.supersededBy : null,
    chain: index.chain(record).map((r) => r.id),
    defects: defects.of(record),
  });
  const result = stacks.map((stack) => {
    const all = stack.records.map(summary);
    const candidates = all
      .filter((r) => r.status === 'current')
      .map((record) => ({ record, critical: hasCritical(record.defects) }))
      .sort((a, b) => compareCandidates(a, b, options.usedFor))
      .map(({ record }) => ({ ...record, noSuccessor: record.defects.length > 0 }));
    return {
      stack: stack.stack,
      title: typeof stack.title === 'string' ? stack.title : stack.stack,
      candidates,
      superseded: all.filter((r) => r.status === 'superseded'),
    };
  });
  return { stacks: result, defectsChecked: defects.checked, notes };
}

function cell(value) {
  return String(value === null || value === undefined || value === '' ? '-' : value)
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}

function defectsCell(defects) {
  if (!defects.length) return 'none known';
  const counts = {};
  for (const d of defects) counts[d.severity] = (counts[d.severity] || 0) + 1;
  return ['critical', 'high', 'moderate', 'low']
    .filter((s) => counts[s])
    .map((s) => `${counts[s]} ${s}`)
    .join(', ');
}

function renderRecordsMarkdown(report) {
  const out = ['# Verified records', ''];
  out.push(
    'Candidates for a new project, in choosing order. Superseded records are listed apart and are not candidates.',
    '',
  );
  for (const stack of report.stacks) {
    out.push(`## ${stack.title} (\`${stack.stack}\`)`, '');
    if (stack.candidates.length) {
      out.push('| # | Record | Level | Date | Used for | Successes | Known defects |');
      out.push('| --- | --- | --- | --- | --- | --- | --- |');
      stack.candidates.forEach((r, i) =>
        out.push(
          `| ${i + 1} | \`${r.id}\` | ${r.level} | ${r.date} | ${cell(r.usedFor)} | ${r.successes} | ${defectsCell(r.defects)} |`,
        ),
      );
      out.push('');
    } else out.push('No candidate.', '');
    for (const r of stack.candidates) {
      if (r.recommendation)
        out.push(
          `- \`${r.id}\` is recommended when: ${r.recommendation.when}. Why: ${r.recommendation.why}`,
        );
      for (const d of r.defects) {
        const ids = d.advisories.length ? ` (${d.advisories.join(', ')})` : '';
        out.push(
          `- \`${r.id}\`: ${d.package} ${d.version}, ${d.severity}: ${d.reason}${ids} [${d.source}]`,
        );
      }
      if (r.noSuccessor) out.push(`- \`${r.id}\`: known defects, no verified successor yet.`);
    }
    if (stack.candidates.some((r) => r.recommendation || r.defects.length)) out.push('');
    if (stack.superseded.length) {
      out.push('Superseded, not candidates:', '');
      for (const r of stack.superseded)
        out.push(`- \`${r.id}\` → ${r.chain.map((id) => `\`${id}\``).join(' → ')}: ${r.reason}`);
      out.push('');
    }
  }
  if (report.notes.length) {
    for (const note of report.notes) out.push(`- ${note}`);
    out.push('');
  }
  return out.join('\n');
}

function renderRecordsJson(report) {
  return JSON.stringify(report, null, 2) + '\n';
}

module.exports = { listRecords, renderRecordsMarkdown, renderRecordsJson };
