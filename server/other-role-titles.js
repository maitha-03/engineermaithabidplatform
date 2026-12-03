'use strict';
// Role types the user wants in the OTHER ROLES tab (2026-11-30), not on the Job Board.
// A title containing one of these goes to Other Roles, unless it is more exactly one of the user's
// main titles (server/job-titles.js: the 164 + 130 lists, which MUST stay on the Job Board).
module.exports = [
  // Frontend & Web Development
  'UI Engineer', 'User Interface Developer', 'User Experience Engineer', 'UX Engineer', 'Web UI Engineer', 'Web Experience Engineer',
  'Frontend Infrastructure Engineer', 'Frontend Architecture Engineer', 'Web Performance Engineer', 'Web Accessibility Engineer',
  'Accessibility Software Engineer', 'Browser Engineer', 'Browser Compatibility Engineer', 'UI Platform Engineer', 'Client-Side Engineer',
  'Client Application Engineer', 'Rich Internet Application Developer', 'Web Components Engineer',
  // Backend & Application Development
  'Server-Side Engineer', 'Server-Side Developer', 'Application Backend Engineer', 'Backend Systems Developer', 'Enterprise Software Engineer',
  'Enterprise Application Developer', 'Enterprise Application Engineer', 'Business Application Developer', 'Business Systems Developer',
  'Transaction Processing Engineer', 'Payment Systems Engineer', 'Payment Software Developer', 'API Platform Developer', 'API Integration Developer',
  'Middleware Engineer', 'Middleware Developer', 'Service-Oriented Architecture Engineer', 'Application Integration Developer',
  'Application Modernization Engineer', 'Legacy Systems Engineer',
  // Mobile & Cross-Platform Development
  'React Native Developer', 'React Native Engineer', 'Flutter Developer', 'Flutter Engineer', 'Cross-Platform Developer',
  'Cross-Platform Software Engineer', 'Cross-Platform Mobile Engineer', 'Mobile UI Engineer', 'Mobile Platform Developer',
  'Mobile Applications Engineer', 'Mobile Systems Engineer', 'iOS Application Developer', 'Android Application Engineer',
  'Wearable Software Engineer', 'Wearable Technology Developer', 'Smart Device Software Engineer', 'TV Application Developer',
  'Automotive Software Developer', 'Automotive Software Engineer', 'In-Car Software Engineer',
  // Software Architecture & Development Leadership
  'Software Architect', 'Solutions Architect', 'Application Architect', 'Enterprise Architect', 'Systems Architect',
  'Software Architecture Engineer', 'Solutions Engineering Developer', 'Lead Developer', 'Software Engineering Lead',
  'Application Development Lead', 'Software Engineering Group Lead', 'Software Development Lead Engineer',
  // Testing & Quality Engineering
  'Software Development Quality Engineer', 'Software Validation Engineer', 'Software Reliability Test Engineer', 'QA Software Developer',
  'QA Software Development Engineer', 'Test Infrastructure Engineer', 'Test Framework Engineer', 'Software Automation Developer',
  'Continuous Testing Engineer', 'Test Platform Engineer', 'Software Certification Engineer', 'Compatibility Test Engineer',
  'Software Performance Test Developer', 'Application Testing Engineer', 'Quality Automation Developer', 'Software Test Architect',
  'Software Quality Architect', 'Test Systems Developer', 'Release Automation Engineer',
  // Database & Data Systems
  'Database Software Developer', 'Database Platform Engineer', 'Database Infrastructure Developer', 'Database Reliability Engineer',
  'Database Performance Engineer', 'Database Applications Developer', 'Database Systems Programmer', 'Data Storage Engineer',
  'Storage Systems Developer', 'Data Services Engineer', 'Data API Engineer', 'Data Infrastructure Developer', 'Data Management Software Engineer',
  'Data Governance Engineer', 'Data Observability Engineer', 'Data Reliability Engineer', 'Data Replication Engineer', 'Data Migration Engineer',
  'Data Connectivity Engineer', 'Database Integration Developer',
  // AI & Emerging Technologies
  'Generative AI Software Developer', 'Generative AI Software Engineer', 'LLM Applications Engineer', 'LLM Infrastructure Developer',
  'LLM Platform Developer', 'AI Product Engineer', 'AI Backend Engineer', 'AI Frontend Engineer', 'AI Systems Developer', 'AI Solutions Developer',
  'AI Automation Developer', 'AI Workflow Engineer', 'AI Orchestration Engineer', 'AI Runtime Engineer', 'AI Evaluation Engineer',
  'AI Quality Engineer', 'AI Model Serving Engineer', 'AI Safety Engineer', 'Prompt Engineer', 'Conversational AI Engineer',
  'Autonomous Agent Developer', 'Multi-Agent Systems Engineer', 'Intelligent Systems Developer', 'Neural Network Software Engineer',
  'Generative Models Engineer',
  // Blockchain & Web3
  'Web3 Engineer', 'Web3 Developer', 'Blockchain Application Engineer', 'Decentralized Application Developer', 'DApp Developer',
  'Solidity Developer', 'Solidity Engineer', 'Ethereum Developer', 'Web3 Frontend Engineer', 'Web3 Backend Engineer',
  'Blockchain Infrastructure Engineer', 'Blockchain Protocol Engineer', 'Distributed Ledger Developer',
  // Gaming, Graphics & Multimedia
  'Gameplay Programmer', 'Gameplay Engineer', 'Game Systems Programmer', 'Game Tools Engineer', 'Game AI Programmer', 'Game Physics Programmer',
  'Graphics Software Engineer', 'Graphics Programmer', 'Rendering Engineer', 'Rendering Software Developer', 'Computer Graphics Developer',
  '3D Software Engineer', '3D Graphics Programmer', 'Simulation Software Engineer', 'Simulation Developer', 'Virtual Reality Developer',
  'VR Software Engineer', 'Augmented Reality Developer', 'AR Software Engineer', 'Mixed Reality Engineer',
  // IoT, Embedded & Specialized Systems
  'Hardware Software Engineer', 'Hardware Integration Engineer', 'IoT Software Engineer', 'IoT Developer', 'IoT Applications Engineer',
  'IoT Platform Engineer', 'Edge Computing Engineer', 'Edge Software Developer', 'Real-Time Systems Developer', 'Real-Time Applications Engineer',
  'Control Systems Software Engineer', 'Robotics Applications Developer', 'Autonomous Software Engineer', 'Sensor Software Engineer',
  'FPGA Software Engineer', 'Digital Signal Processing Engineer', 'DSP Software Developer', 'Parallel Computing Engineer',
  'High Performance Computing Engineer', 'Scientific Software Developer',
  // Enterprise Software Development
  'ERP Software Developer', 'ERP Engineer', 'CRM Software Developer', 'CRM Engineer', 'SAP Developer', 'SAP Software Engineer',
  'ServiceNow Developer', 'ServiceNow Engineer', 'Dynamics 365 Developer', 'Microsoft Dynamics Engineer', 'Fintech Software Engineer',
  'Financial Software Developer', 'Banking Software Engineer', 'Insurance Software Developer', 'Healthcare Software Engineer',
  'Medical Software Developer', 'E-commerce Software Engineer', 'E-commerce Developer',
  // Developer Tools & Infrastructure
  'Internal Tools Engineer', 'Developer Tools Engineer', 'Tooling Engineer', 'Engineering Productivity Engineer', 'Software Toolchain Engineer',
  'CI/CD Engineer', 'Build Systems Engineer', 'Build and Automation Engineer', 'Observability Engineer', 'Monitoring Software Engineer',
  'Logging Infrastructure Engineer', 'Tracing Infrastructure Engineer', 'Software Supply Chain Engineer', 'Developer Infrastructure Developer',
  'Engineering Systems Engineer', 'Compute Platform Developer', 'Runtime Infrastructure Developer', 'Application Performance Engineer',
  'Software Operations Engineer', 'Production Engineer',
];
