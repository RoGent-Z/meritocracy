import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceDir = path.join(rootDir, 'source');
const outDir = path.join(rootDir, 'public', 'data');

const MAOGAI_CHAPTERS = [
  { id: 'intro', label: '导论', shortLabel: '导论', start: 0, end: 76 },
  { id: 'ch1', label: '第一章 毛泽东思想及其历史地位', shortLabel: '第一章', start: 77, end: 159 },
  { id: 'ch2', label: '第二章 新民主主义革命理论', shortLabel: '第二章', start: 160, end: 354 },
  { id: 'ch3', label: '第三章 社会主义改造理论', shortLabel: '第三章', start: 355, end: 589 },
  { id: 'ch4', label: '第四章 社会主义建设道路初步探索的理论成果', shortLabel: '第四章', start: 590, end: 727 },
  { id: 'ch5', label: '第五章 中国特色社会主义理论体系的形成发展', shortLabel: '第五章', start: 728, end: 863 },
  { id: 'ch6', label: '第六章 邓小平理论', shortLabel: '第六章', start: 864, end: 1031 },
  { id: 'ch7', label: '第七章 “三个代表”重要思想', shortLabel: '第七章', start: 1032, end: 1129 },
  { id: 'ch8', label: '第八章 科学发展观', shortLabel: '第八章', start: 1130, end: 1234 },
  { id: 'review', label: '综合巩固', shortLabel: '综合巩固', start: 1235, end: 1317 },
  { id: 'essay', label: '简答背诵', shortLabel: '简答背诵', start: 1318, end: 1343 },
];

const ENGLISH_GROUP_SIZE = 50;

function readJson(filename) {
  const fullPath = path.join(sourceDir, filename);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function pad(n, width = 4) {
  return String(n).padStart(width, '0');
}

function findMaogaiChapter(index) {
  const found = MAOGAI_CHAPTERS.find((ch) => index >= ch.start && index <= ch.end);
  if (!found) throw new Error(`No Maogai chapter mapped for index ${index}`);
  return found;
}

function buildMaogai() {
  const raw = readJson('毛概题库.json');
  if (!Array.isArray(raw) || raw.length !== 1344) {
    throw new Error(`Expected 1344 Maogai questions, got ${Array.isArray(raw) ? raw.length : typeof raw}`);
  }

  const questions = raw.map((item, idx) => {
    const title = String(item.title ?? '').trim();
    const optionsList = Array.isArray(item.options) ? item.options.map((o) => String(o ?? '').trim()) : [];
    const rawAnswer = String(item.answer ?? '').trim();
    const chapter = findMaogaiChapter(idx);

    let type;
    let answer;
    let acceptedAnswers = null;
    if (optionsList.length === 0) {
      if (chapter.id === 'essay') {
        type = 'essay';
        answer = rawAnswer;
      } else {
        type = 'fill';
        answer = rawAnswer;
        acceptedAnswers = rawAnswer
          .split(/[;；]/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    } else if (optionsList.length === 2) {
      type = 'judge';
      answer = rawAnswer.toUpperCase();
    } else {
      const normalized = rawAnswer.toUpperCase().replace(/\s+/g, '').split('').sort().join('');
      type = normalized.length > 1 ? 'multi' : 'single';
      answer = normalized;
    }

    const options = {};
    optionsList.forEach((opt, i) => {
      options[String.fromCharCode(65 + i)] = opt;
    });

    if (optionsList.length > 0) {
      if (!answer || [...answer].some((ch) => !(ch in options))) {
        throw new Error(`Invalid Maogai answer at index ${idx}: "${rawAnswer}" for ${optionsList.length} options`);
      }
    }

    return {
      id: `mg-${pad(idx)}`,
      order: idx + 1,
      type,
      chapterId: chapter.id,
      chapter: chapter.label,
      title,
      options,
      optionCount: optionsList.length,
      answer,
      ...(acceptedAnswers ? { acceptedAnswers } : {}),
    };
  });

  const typeCounts = questions.reduce((acc, q) => {
    acc[q.type] = (acc[q.type] || 0) + 1;
    return acc;
  }, {});

  const chapters = MAOGAI_CHAPTERS.map((ch) => {
    const items = questions.filter((q) => q.chapterId === ch.id);
    const counts = items.reduce((acc, q) => {
      acc[q.type] = (acc[q.type] || 0) + 1;
      return acc;
    }, {});
    return {
      id: ch.id,
      label: ch.label,
      shortLabel: ch.shortLabel,
      total: items.length,
      counts,
    };
  });

  return {
    key: 'maogai',
    title: '毛概题库',
    version: 1,
    total: questions.length,
    typeCounts,
    chapters,
    questions,
  };
}

function parseEnglishExplanation(explanation) {
  const text = String(explanation ?? '').trim();
  const sepIdx = text.indexOf('—');
  if (sepIdx === -1) {
    return { term: '', meaning: text };
  }
  return {
    term: text.slice(0, sepIdx).trim(),
    meaning: text.slice(sepIdx + 1).trim(),
  };
}

function buildEnglish() {
  const raw = readJson('英语课文词汇填空题库.json');
  if (!Array.isArray(raw) || raw.length !== 475) {
    throw new Error(`Expected 475 English questions, got ${Array.isArray(raw) ? raw.length : typeof raw}`);
  }

  const groupCount = Math.ceil(raw.length / ENGLISH_GROUP_SIZE);
  const groupMap = new Map();

  const questions = raw.map((item, idx) => {
    const title = String(item.title ?? '').trim();
    const optionsList = Array.isArray(item.options) ? item.options.map((o) => String(o ?? '').trim()) : [];
    const answer = String(item.answer ?? '').trim().toUpperCase();
    const explanation = String(item.explanation ?? '').trim();
    const { term, meaning } = parseEnglishExplanation(explanation);

    const options = {};
    optionsList.forEach((opt, i) => {
      options[String.fromCharCode(65 + i)] = opt;
    });

    if (optionsList.length !== 4 || !(answer in options)) {
      throw new Error(`Invalid English item at index ${idx}: answer="${answer}", opts=${optionsList.length}`);
    }

    const groupNum = Math.floor(idx / ENGLISH_GROUP_SIZE) + 1;
    const startOrder = (groupNum - 1) * ENGLISH_GROUP_SIZE + 1;
    const endOrder = Math.min(groupNum * ENGLISH_GROUP_SIZE, raw.length);
    const groupId = `g${pad(groupNum, 2)}`;
    if (!groupMap.has(groupId)) {
      groupMap.set(groupId, {
        id: groupId,
        label: `第 ${groupNum} 组`,
        rangeLabel: `${startOrder}–${endOrder}`,
        total: 0,
      });
    }
    groupMap.get(groupId).total += 1;

    return {
      id: `en-${pad(idx)}`,
      order: idx + 1,
      type: 'single',
      groupId,
      group: `第 ${groupNum} 组（${startOrder}–${endOrder}）`,
      title,
      options,
      optionCount: optionsList.length,
      answer,
      answerText: options[answer],
      term: term || options[answer],
      meaning,
      explanation,
    };
  });

  if (groupMap.size !== groupCount) {
    throw new Error(`Unexpected English group count: ${groupMap.size} !== ${groupCount}`);
  }

  return {
    key: 'english',
    title: '英语课文词汇填空题库',
    version: 1,
    total: questions.length,
    groupSize: ENGLISH_GROUP_SIZE,
    groups: [...groupMap.values()],
    questions,
  };
}

function writeBank(name, payload) {
  const jsonText = JSON.stringify(payload, null, 0);
  fs.writeFileSync(path.join(outDir, `${name}.json`), jsonText, 'utf8');
  const jsText = `/* Generated by scripts/build-data.mjs — do not edit directly */\nwindow.EXAM_QUIZ_BANKS = window.EXAM_QUIZ_BANKS || {};\nwindow.EXAM_QUIZ_BANKS[${JSON.stringify(name)}] = ${jsonText};\n`;
  fs.writeFileSync(path.join(outDir, `${name}.js`), jsText, 'utf8');
}

fs.mkdirSync(outDir, { recursive: true });
const maogai = buildMaogai();
const english = buildEnglish();
writeBank('maogai', maogai);
writeBank('english', english);

console.log(`Built maogai: ${maogai.total} questions`, maogai.typeCounts);
console.log(`Built english: ${english.total} questions in ${english.groups.length} groups`);
