module.exports = {
  output: "export",
  basePath: process.env.NODE_ENV === "development" ? "" : "/SketchesXR",
  turbopack: { root: __dirname },
  images: {
    unoptimized: true,
  },
};
