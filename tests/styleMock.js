module.exports = new Proxy(
  {},
  {
    get(_target, prop) {
      return String(prop);
    },
  },
);

