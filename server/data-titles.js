'use strict';
// The user's Data & AI title list (2026-12-02). These jobs are fetched like the others, but appear on the
// Job Board / Bonus Links ONLY when the "Data Engineer" filter is on (and the rest of the board then
// shows only the other software jobs). Never-add words still win (settings.excludedTitles).
const GROUPS = [
  { name: 'Data Engineering', titles: ['Data Engineer', 'Senior Data Engineer', 'Junior Data Engineer', 'Lead Data Engineer', 'Staff Data Engineer',
    'Principal Data Engineer', 'Big Data Engineer', 'Cloud Data Engineer', 'Analytics Engineer', 'Data Pipeline Engineer', 'Data Platform Engineer',
    'Data Integration Engineer', 'Data Warehouse Engineer', 'Data Lake Engineer', 'ETL Engineer', 'ELT Engineer', 'Streaming Data Engineer',
    'Real-Time Data Engineer', 'Distributed Data Engineer', 'Database Engineer', 'Data Infrastructure Engineer', 'Data Modeling Engineer',
    'Data Migration Engineer'] },
  { name: 'Data Science and Analytics', titles: ['Data Scientist', 'Senior Data Scientist', 'Junior Data Scientist', 'Lead Data Scientist',
    'Staff Data Scientist', 'Principal Data Scientist', 'Applied Data Scientist', 'Research Data Scientist', 'Product Data Scientist',
    'Decision Scientist', 'Computational Data Scientist', 'Statistical Data Scientist', 'Quantitative Data Scientist', 'Data Science Engineer',
    'Data Analyst', 'Senior Data Analyst', 'Junior Data Analyst', 'Business Data Analyst', 'Product Data Analyst', 'Quantitative Analyst',
    'Statistical Analyst', 'BI Engineer', 'Business Intelligence Engineer', 'Predictive Analytics Engineer', 'Forecasting Scientist'] },
  { name: 'AI Engineering', titles: ['AI Engineer', 'Senior AI Engineer', 'Junior AI Engineer', 'Lead AI Engineer', 'Staff AI Engineer',
    'Principal AI Engineer', 'Applied AI Engineer', 'AI/ML Engineer', 'AI Software Engineer', 'AI Applications Engineer', 'AI Systems Engineer',
    'AI Integration Engineer', 'AI Product Engineer', 'AI Automation Engineer', 'AI Developer', 'AI Research Engineer', 'AI Backend Engineer',
    'AI Workflow Engineer', 'AI Deployment Engineer', 'AI Production Engineer'] },
  { name: 'Machine Learning', titles: ['Machine Learning Engineer', 'Senior Machine Learning Engineer', 'Junior Machine Learning Engineer',
    'Lead Machine Learning Engineer', 'Staff Machine Learning Engineer', 'Principal Machine Learning Engineer', 'ML Engineer', 'Applied ML Engineer',
    'ML Software Engineer', 'ML Systems Engineer', 'ML Platform Engineer', 'ML Infrastructure Engineer', 'ML Applications Engineer',
    'ML Research Engineer', 'ML Deployment Engineer', 'ML Performance Engineer', 'Deep Learning Engineer', 'Neural Network Engineer',
    'Reinforcement Learning Engineer', 'Predictive Modeling Engineer', 'Recommendation Systems Engineer'] },
  { name: 'Generative AI and LLM', titles: ['Generative AI Engineer', 'Senior Generative AI Engineer', 'GenAI Engineer', 'Applied Generative AI Engineer',
    'Generative AI Developer', 'LLM Engineer', 'Senior LLM Engineer', 'LLM Developer', 'LLM Application Engineer', 'LLM Research Engineer',
    'LLM Fine-Tuning Engineer', 'LLM Inference Engineer', 'LLM Evaluation Engineer', 'Foundation Model Engineer', 'AI Agent Engineer',
    'Agentic AI Engineer', 'AI Agent Developer', 'Autonomous AI Engineer', 'Multi-Agent Systems Engineer', 'RAG Engineer',
    'Retrieval-Augmented Generation Engineer', 'Prompt Engineer', 'Context Engineer', 'AI Orchestration Engineer'] },
  { name: 'MLOps and AI Infrastructure', titles: ['MLOps Engineer', 'Senior MLOps Engineer', 'ML Platform Engineer', 'AI Platform Engineer',
    'AI Infrastructure Engineer', 'ML Infrastructure Engineer', 'LLMOps Engineer', 'LLM Infrastructure Engineer', 'Model Deployment Engineer',
    'Model Serving Engineer', 'Model Monitoring Engineer', 'Model Optimization Engineer', 'Model Reliability Engineer', 'ML Production Engineer',
    'AI Inference Engineer', 'AI Performance Engineer', 'ML Reliability Engineer', 'AI Observability Engineer', 'DataOps Engineer',
    'Cloud ML Engineer', 'Cloud AI Engineer'] },
  { name: 'AI Research and Applied Science', titles: ['AI Research Scientist', 'Machine Learning Research Scientist', 'Research Scientist, AI',
    'Research Scientist, ML', 'Applied AI Scientist', 'Applied Machine Learning Scientist', 'AI Researcher', 'Machine Learning Researcher',
    'Deep Learning Researcher', 'Deep Learning Scientist', 'Generative AI Researcher', 'Foundation Model Researcher', 'NLP Research Scientist',
    'Computer Vision Research Scientist', 'Reinforcement Learning Scientist', 'Multimodal AI Researcher', 'AI Algorithm Engineer',
    'Machine Learning Algorithm Engineer'] },
  { name: 'NLP and Computer Vision', titles: ['NLP Engineer', 'Natural Language Processing Engineer', 'NLP Developer', 'NLP Scientist',
    'Natural Language Understanding Engineer', 'Conversational AI Engineer', 'Speech AI Engineer', 'Speech Processing Engineer',
    'Speech Recognition Engineer', 'Computer Vision Engineer', 'Computer Vision Developer', 'Computer Vision Scientist', 'Image Processing Engineer',
    'Image Recognition Engineer', 'Video AI Engineer', 'Search Relevance Engineer', 'Information Retrieval Engineer', 'Recommendation Systems Engineer'] },
  { name: 'Other Data and AI Specializations', titles: ['Synthetic Data Engineer', 'Synthetic Data Scientist', 'AI Data Engineer', 'AI Data Scientist',
    'AI Data Analyst', 'Data Quality Engineer', 'Data Validation Engineer', 'Data Reliability Engineer', 'Data Observability Engineer',
    'Data Modeling Engineer', 'Data Pipeline Developer', 'Data Platform Developer', 'Data Integration Developer', 'Knowledge Graph Engineer',
    'Ontology Engineer', 'Vector Database Engineer', 'Embedding Engineer', 'Training Data Engineer', 'Dataset Engineer', 'AI Evaluation Engineer',
    'AI Testing Engineer', 'AI Quality Engineer', 'Model Validation Engineer', 'Responsible AI Engineer', 'AI Safety Engineer'] },
];

// Top-priority titles: searched on the job sites (the others are matched in the results).
const PRIORITY = ['Data Engineer', 'Data Scientist', 'Senior Data Scientist', 'Data Analyst', 'Analytics Engineer', 'AI Engineer', 'Senior AI Engineer',
  'Applied AI Engineer', 'AI/ML Engineer', 'Machine Learning Engineer', 'Senior Machine Learning Engineer', 'Applied ML Engineer',
  'Generative AI Engineer', 'LLM Engineer', 'Agentic AI Engineer', 'AI Agent Engineer', 'MLOps Engineer', 'LLMOps Engineer', 'AI Research Engineer',
  'Deep Learning Engineer', 'NLP Engineer', 'Computer Vision Engineer', 'RAG Engineer', 'AI Applications Engineer', 'ML Platform Engineer',
  'Data Platform Engineer', 'Big Data Engineer', 'Cloud Data Engineer', 'AI Infrastructure Engineer', 'AI Evaluation Engineer'];

// Earlier Data Engineer chip titles kept as well (Full Stack AI Engineer, Senior Agentic AI Engineer...).
const EARLIER = ['Senior AI/ML Engineer', 'Senior Applied AI Engineer', 'Full Stack AI Engineer', 'Senior Agentic AI Engineer', 'AI / ML Engineer'];

const ALL = [...new Set([...GROUPS.flatMap((g) => g.titles), ...PRIORITY, ...EARLIER])];

module.exports = { GROUPS, PRIORITY, ALL };
