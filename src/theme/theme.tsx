import { createTheme, alpha } from '@mui/material/styles';

const theme = createTheme({
  typography: {
    fontFamily: 'Discovery, Roboto, Arial, sans-serif',
    h6: { fontWeight: 800 },
    subtitle1: { fontWeight: 700 },
    button: { fontWeight: 700 },
  },
  direction: 'rtl',
  shape: {
    borderRadius: 12,
  },
  palette: {
    primary: {
      main: '#1E295B',
    },
    secondary: {
      main: '#1CB89C',
    },
    warning: {
      main: '#FBB116',
    },
    error: {
      main: '#D71C55',
    },
    info: {
      main: '#2BADE3',
    },
    success: {
      main: '#1CB89C',
    },
    background: {
      default: '#F6F8FB',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#1E295B',
      secondary: alpha('#1E295B', 0.68),
    },
    divider: alpha('#1E295B', 0.12),
    action: {
      hover: alpha('#2BADE3', 0.08),
      selected: alpha('#2BADE3', 0.12),
      disabledBackground: alpha('#1E295B', 0.06),
      focus: alpha('#2BADE3', 0.18),
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: '#F6F8FB',
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
        outlined: {
          borderColor: alpha('#1E295B', 0.12),
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 16,
        },
      },
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 12,
          textTransform: 'none',
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 12,
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 999,
          fontWeight: 700,
        },
        outlined: {
          borderColor: alpha('#1E295B', 0.18),
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: alpha('#1E295B', 0.12),
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          borderRadius: 10,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 12,
        },
        notchedOutline: {
          borderColor: alpha('#1E295B', 0.18),
        },
      },
    },
  },
});

export default theme;
