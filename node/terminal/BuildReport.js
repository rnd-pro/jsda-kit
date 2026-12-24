import path from 'path';
import CFG from '../../cfg/CFG.js';
import { LiveLine } from './LiveLine.js';
import { LOGO_COLORS, brightColor, countFiles, formatSize, formatTime, hasStyle, header, paint, tagLine } from './theme.js';

/** @typedef {import('./theme.js').TileColor} TileColor */

/**
 * @typedef {Object} OutputFile
 * @property {Number} size
 * @property {Boolean} [isCopy]
 */

/**
 * @typedef {Object} ReportRow
 * @property {String} type
 * @property {String} label
 * @property {Number} size
 */

/** @type {Object<string, TileColor>} */
const TYPE_COLORS = {
  html: 'blue',
  css: 'magenta',
  js: 'yellow',
  svg: 'green',
  pdf: 'red',
  copy: 'cyan',
};

const TYPE_ORDER = [
  'html',
  'css',
  'js',
];

const MAX_LISTED_FILES = 30;
const LARGEST_FILES_COUNT = 5;
const PROGRESS_TILES = 24;
const BAR_WIDTH = 16;
const ROW_EXTRA_WIDTH = 40;

/**
 * @param {String} type
 * @returns {Number}
 */
function getTypeRank(type) {
  let index = TYPE_ORDER.indexOf(type);
  return index < 0 ? TYPE_ORDER.length : index;
}

/**
 * @param {ReportRow} a
 * @param {ReportRow} b
 * @returns {Number}
 */
function compareRows(a, b) {
  return getTypeRank(a.type) - getTypeRank(b.type)
    || a.type.localeCompare(b.type)
    || a.label.localeCompare(b.label);
}

/**
 * @param {{ size: Number }[]} items
 * @returns {Number}
 */
function sumSizes(items) {
  return items.reduce((sum, { size }) => sum + size, 0);
}

/**
 * @param {ReportRow[]} rows
 * @returns {ReportRow[]} One row per type
 */
function groupByType(rows) {
  return Object.entries(Object.groupBy(rows, ({ type }) => type)).map(([type, typeRows]) => ({
    type,
    label: countFiles(typeRows.length),
    size: sumSizes(typeRows),
  }));
}

/**
 * @param {String} filePath
 * @returns {String} Dimmed folder and the file name
 */
function formatPath(filePath) {
  let nameStart = filePath.lastIndexOf('/') + 1;
  return paint('dim', filePath.slice(0, nameStart)) + filePath.slice(nameStart);
}

/**
 * @param {ReportRow[]} rows
 * @returns {String[]}
 */
function formatRows(rows) {
  let labelWidth = Math.max(...rows.map(({ label }) => label.length)) + 2;
  let maxSize = Math.max(...rows.map(({ size }) => size), 1);
  let hasBars = hasStyle() && (process.stdout.columns || 80) >= labelWidth + ROW_EXTRA_WIDTH;
  return rows.map(({ type, label, size }) => {
    let color = TYPE_COLORS[type] || 'white';
    let barLength = Math.max(1, Math.round(size / maxSize * BAR_WIDTH));
    let bar = hasBars
      ? paint(brightColor(color), '█'.repeat(barLength)) + paint('dim', '░'.repeat(BAR_WIDTH - barLength))
      : '';
    return tagLine(type.toUpperCase(), color, formatPath(label) + ' '.repeat(labelWidth - label.length) + bar + formatSize(size).padStart(10));
  });
}

/**
 * Terminal report of one static build. The SSG watcher sets JSDA_WATCH_CHANGE for the builds it starts:
 * empty for the first build, the changed path for rebuilds.
 */
export class BuildReport {

  #startTime = performance.now();
  #liveLine = new LiveLine();
  #entryCount = 0;
  #doneCount = 0;
  #changedPath = process.env.JSDA_WATCH_CHANGE;

  get duration() {
    return performance.now() - this.#startTime;
  }

  /**
   * @param {Number} entryCount
   */
  start(entryCount) {
    this.#entryCount = entryCount;
    if (!CFG.log) return;
    if (this.#changedPath === undefined) {
      console.log(header('build', `${CFG.static.sourceDir} > ${CFG.static.outputDir}`));
    }
    if (process.stdout.isTTY && hasStyle()) {
      this.#liveLine.start();
    }
  }

  entryDone() {
    this.#doneCount++;
    this.#liveLine.update(() => {
      let filledCount = Math.round(this.#doneCount / this.#entryCount * PROGRESS_TILES);
      let tiles = Array.from({ length: PROGRESS_TILES }, (_, index) => index < filledCount
        ? paint(brightColor(LOGO_COLORS[Math.floor(index / 2) % LOGO_COLORS.length]), '█')
        : paint('dim', '░'));
      return ` ${tiles.join('')}  ${this.#doneCount}/${this.#entryCount}`;
    });
  }

  stop() {
    this.#liveLine.stop();
  }

  /**
   * @param {String[]} warnings Repeated warnings are printed once with a count
   */
  printWarnings(warnings) {
    if (!CFG.log) return;
    for (let [message, { length }] of Object.entries(Object.groupBy(warnings, (warning) => warning))) {
      let count = length > 1 ? paint('dim', `  ${length} times`) : '';
      console.log(tagLine('WARN', 'yellow', message.trim().replaceAll('\n', '\n   ') + count));
    }
  }

  /**
   * @param {Map<String, OutputFile>} outputs
   * @param {Number} deletedCount Files of earlier builds
   */
  printOutputs(outputs, deletedCount) {
    if (!CFG.log) return;
    let files = [...outputs.values()];
    let total = `${countFiles(files.length)}, ${formatSize(sumSizes(files))} in ${paint('bold', formatTime(this.duration))}`;
    if (deletedCount) {
      total += `, ${countFiles(deletedCount)} of earlier builds deleted`;
    }
    if (this.#changedPath) {
      console.log(tagLine('DONE', 'green', `${this.#changedPath} > ${total}`));
      return;
    }

    let isVerbose = Boolean(process.env.JSDA_VERBOSE);
    /** @type {ReportRow[]} */
    let rows = [...outputs].map(([outPath, { size, isCopy }]) => ({
      type: isCopy ? 'copy' : path.extname(outPath).slice(1) || 'file',
      label: path.relative(String(CFG.static.outputDir), outPath).split(path.sep).join('/'),
      size,
    })).sort(compareRows);
    let builtRows = rows.filter(({ type }) => type !== 'copy');
    let copiedRows = rows.filter(({ type }) => type === 'copy');
    let isCollapsed = !isVerbose && builtRows.length > MAX_LISTED_FILES;
    let listedRows = [
      ...(isCollapsed ? groupByType(builtRows) : builtRows),
      ...(isVerbose ? copiedRows : groupByType(copiedRows)),
    ];

    let lines = listedRows.length ? [...formatRows(listedRows), ''] : [];
    if (isCollapsed) {
      let largestRows = builtRows.toSorted((a, b) => b.size - a.size).slice(0, LARGEST_FILES_COUNT);
      lines.push(paint('dim', hasStyle() ? ' Largest files' : 'Largest files'), ...formatRows(largestRows), '');
    }
    console.log([...lines, tagLine('DONE', 'green', total)].join('\n'));
  }

}
