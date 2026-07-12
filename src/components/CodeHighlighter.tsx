'use client';

import { PrismLight as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';

import sas from 'react-syntax-highlighter/dist/esm/languages/prism/sas';
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python';
import r from 'react-syntax-highlighter/dist/esm/languages/prism/r';
import sql from 'react-syntax-highlighter/dist/esm/languages/prism/sql';
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash';
import xml from 'react-syntax-highlighter/dist/esm/languages/prism/xml-doc';
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json';

// Register languages
SyntaxHighlighter.registerLanguage('sas', sas);
SyntaxHighlighter.registerLanguage('python', python);
SyntaxHighlighter.registerLanguage('r', r);
SyntaxHighlighter.registerLanguage('sql', sql);
SyntaxHighlighter.registerLanguage('bash', bash);
SyntaxHighlighter.registerLanguage('sh', bash); // alias
SyntaxHighlighter.registerLanguage('xml', xml);
SyntaxHighlighter.registerLanguage('json', json);

interface Props {
  code: string;
  language?: string;
}

export default function CodeHighlighter({ code, language = 'text' }: Props) {
  const langMap: Record<string, string> = {
    'sas': 'sas',
    'python': 'python',
    'py': 'python',
    'r': 'r',
    'sql': 'sql',
    'javascript': 'javascript',
    'js': 'javascript',
    'typescript': 'typescript',
    'ts': 'typescript',
    'bash': 'bash',
    'sh': 'bash',
    'shell': 'bash',
    'xml': 'xml',
    'html': 'xml',
    'define': 'xml', // Common for CDISC Define.xml
    'json': 'json'
  };

  // Default to text (no highlighting) if language isn't found, 
  // rather than forcing SAS which looks broken for XML/Bash
  const cleanLang = langMap[language.toLowerCase()] || 'text';

  return (
    <div className="rounded-lg overflow-hidden text-sm my-4">
      <SyntaxHighlighter
        language={cleanLang}
        style={vscDarkPlus}
        customStyle={{
          margin: 0,
          padding: '1.5rem',
          fontSize: '0.875rem', 
          lineHeight: '1.5',
          background: '#1e293b', 
        }}
        wrapLines={true}
        wrapLongLines={true}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}
