FROM kasmweb/ubuntu-jammy-desktop:1.18.0

USER root

ENV HOME /home/kasm-default-profile
ENV STARTUPDIR /dockerstartup
WORKDIR $HOME

# Install Jupyter
RUN pip3 install notebook jupyterlab

# Disable Jupyter auth via config files
RUN mkdir -p $HOME/.jupyter
RUN cat > $HOME/.jupyter/jupyter_server_config.py << 'EOF'
c.ServerApp.token = ''
c.ServerApp.password = ''
c.IdentityProvider.token = ''
c.ServerApp.allow_origin = '*'
c.ServerApp.disable_check_xsrf = True
EOF
RUN cat > $HOME/.jupyter/jupyter_notebook_config.py << 'EOF'
c.NotebookApp.token = ''
c.NotebookApp.password = ''
c.NotebookApp.allow_origin = '*'
EOF
RUN chown -R 1000:0 $HOME/.jupyter

# Add Jupyter Notebook desktop shortcut
RUN cat > $HOME/Desktop/jupyter-notebook.desktop << 'EOF'
[Desktop Entry]
Version=1.0
Type=Application
Name=Jupyter Notebook
Comment=Launch Jupyter Notebook
Exec=bash -c "jupyter notebook --no-browser --ip=0.0.0.0 --allow-root --notebook-dir=/home/kasm-user --NotebookApp.token='' --ServerApp.token='' --IdentityProvider.token='' --NotebookApp.password='' --ServerApp.password='' 2>&1 | tee /tmp/jupyter.log & sleep 4 && xdg-open http://localhost:8888"
Icon=python3
Terminal=false
Categories=Development;Science;
StartupNotify=true
EOF

RUN chmod +x $HOME/Desktop/jupyter-notebook.desktop \
    && chown 1000:0 $HOME/Desktop/jupyter-notebook.desktop

# Fix system jupyter .desktop files to include --allow-root and no auth
RUN find /usr -name "*jupyter*notebook*.desktop" -o -name "*notebook*.desktop" 2>/dev/null | \
    xargs -I{} sed -i 's|Exec=.*jupyter.*notebook.*|Exec=bash -c "jupyter notebook --allow-root --NotebookApp.token= --ServerApp.token= --IdentityProvider.token= --notebook-dir=/home/kasm-user"|g' {}

RUN chown 1000:0 $HOME
RUN $STARTUPDIR/set_user_permission.sh $HOME

ENV HOME /home/kasm-user
WORKDIR $HOME
RUN mkdir -p $HOME && chown -R 1000:0 $HOME
USER 1000