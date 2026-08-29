#ifndef _WINDOW_
#define _WINDOW_

// Headless stub replacing the Qt MainWindow.
// The algorithm code only ever calls update() on it (GUI refresh) — a no-op here.
class MainWindow
{
public:
    void update() {}
};

#endif // _WINDOW_
