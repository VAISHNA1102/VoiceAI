function createAuthController({ authService }) {
  return {
    register: async (req, res, next) => {
      try {
        const user = await authService.registerHrUser(req.body);
        return res.status(201).json({
          success: true,
          data: { user }
        });
      } catch (error) {
        if (error.code === "P2002") {
          return res.status(409).json({
            success: false,
            message: "An account with this email already exists"
          });
        }

        return next(error);
      }
    },

    login: async (req, res, next) => {
      try {
        const result = await authService.login(req.body);

        if (!result) {
          return res.status(401).json({
            success: false,
            message: "Invalid email or password"
          });
        }

        return res.status(200).json({
          success: true,
          data: result
        });
      } catch (error) {
        return next(error);
      }
    },

    me: (req, res) => res.status(200).json({
      success: true,
      data: { user: req.user }
    })
  };
}

module.exports = createAuthController;
