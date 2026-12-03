'use strict';
// Registry of job sources. To add one, create an adapter exporting
// { id, name, perQuery, method, configured(), setupHint, fetch(query, ctx) } and list it here.
const { sources: aggregators } = require('./aggregators');

module.exports = {
  careers: require('./careers'),
  linkedin: require('./linkedin'),
  jobright: require('./jobright'),
  remoteyeah: require('./remoteyeah'),
  workable: require('./workable'),
  smartrecruiters: require('./smartrecruiters'), // SmartRecruiters' job search across all its companies
  ...aggregators,
  jobharbor: require('./jobharbor'),
  himalayas: require('./himalayas'), // official public jobs API (replaces the old feed reader)
  ycombinator: require('./ycombinator'), // public YC startup job pages
  mygreenhouse: require('./mygreenhouse'), // signed-in Greenhouse job search -> new company boards
  simplify: require('./simplify'), // account connection only (no public job feed)
};
