module.exports = {
  testEnvironment: 'jsdom',
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  moduleNameMapper: {
    '\\.module\\.css$': '<rootDir>/tests/styleMock.js',
  },
  transform: {
    '^.+\\.(ts|tsx)$': [
      'ts-jest',
      {
        tsconfig: {
          module: 'commonjs',
        },
      },
    ],
  },
  collectCoverageFrom: [
    '<rootDir>/src/services/**/*.ts',
    '<rootDir>/src/renderer/**/*.ts',
    '<rootDir>/src/stores/**/*.ts',
    '<rootDir>/src/agents-config/**/*.ts',
    '<rootDir>/*.ts',
    '!<rootDir>/vite.config.ts',
    '!<rootDir>/src/index.ts',
    '!<rootDir>/src/main.ts',
    '!<rootDir>/src/ui/**',
    '!<rootDir>/dist/**',
  ],
  coveragePathIgnorePatterns: ['<rootDir>/vite.config.ts', '<rootDir>/dist/'],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 90,
      lines: 90,
      statements: 90,
    },
  },
};
